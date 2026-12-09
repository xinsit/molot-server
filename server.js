const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 2e7 });

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '20mb' }));
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const users = {};
const messages = {};

function getChatId(u1, u2) {
  if (u1 === u2) return `saved__${u1}`;
  return [u1, u2].sort().join('__');
}
io.on('connection', (socket) => {
  socket.on('login', ({ username, name, avatar, bio }) => {
    const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!cleanUser) return;

    if (!users[cleanUser]) {
      users[cleanUser] = {
        username: cleanUser,
        name: name || cleanUser,
        avatar: avatar || '',
        bio: bio || 'В сети MolotGram',
        socketId: socket.id,
        online: true,
        lastSeen: 'в сети'
      };
    } else {
      users[cleanUser].socketId = socket.id;
      users[cleanUser].online = true;
      users[cleanUser].lastSeen = 'в сети';
      if (name) users[cleanUser].name = name;
      if (avatar) users[cleanUser].avatar = avatar;
      if (bio) users[cleanUser].bio = bio;
    }

    socket.username = cleanUser;
    socket.emit('login_success', users[cleanUser]);
    io.emit('users_list', Object.values(users));
  });

  socket.on('update_profile', ({ name, avatar, bio }) => {
    const u = users[socket.username];
    if (!u) return;
    if (name) u.name = name;
    if (bio !== undefined) u.bio = bio;
    if (avatar !== undefined) u.avatar = avatar;
    socket.emit('login_success', u);
    io.emit('users_list', Object.values(users));
  });

  socket.on('get_messages', ({ withUser }) => {
    if (!socket.username) return;
    const chatId = getChatId(socket.username, withUser);
    const chatMsgs = messages[chatId] || [];
    
    let updated = false;
    chatMsgs.forEach(m => {
      if (m.to === socket.username && !m.read) {
        m.read = true;
        updated = true;
      }
    });

    socket.emit('chat_history', { withUser, messages: chatMsgs });
    if (updated && users[withUser]?.socketId) {
      io.to(users[withUser].socketId).emit('messages_read', { byUser: socket.username });
    }
  });

  socket.on('mark_read', ({ withUser }) => {
    if (!socket.username) return;
    const chatId = getChatId(socket.username, withUser);
    const chatMsgs = messages[chatId] || [];
    chatMsgs.forEach(m => {
      if (m.to === socket.username) m.read = true;
    });
    if (users[withUser]?.socketId) {
      io.to(users[withUser].socketId).emit('messages_read', { byUser: socket.username });
    }
  });

  socket.on('typing', ({ to, isTyping }) => {
    if (!socket.username || !users[to]?.socketId) return;
    io.to(users[to].socketId).emit('peer_typing', { from: socket.username, isTyping });
  });
  socket.on('send_message', ({ to, type, content, replyTo }) => {
    if (!socket.username || !content) return;
    const chatId = getChatId(socket.username, to);
    if (!messages[chatId]) messages[chatId] = [];

    const msg = {
      id: Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      sender: socket.username,
      to,
      type: type || 'text',
      content,
      replyTo: replyTo || null,
      reactions: {},
      read: to === socket.username,
      edited: false,
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    };
    messages[chatId].push(msg);

    socket.emit('new_message', msg);
    if (to !== socket.username && users[to]?.socketId) {
      io.to(users[to].socketId).emit('new_message', msg);
    }
  });

  socket.on('react_message', ({ withUser, msgId, emoji }) => {
    if (!socket.username) return;
    const chatId = getChatId(socket.username, withUser);
    const msg = (messages[chatId] || []).find(m => m.id === msgId);
    if (!msg) return;

    if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
    const idx = msg.reactions[emoji].indexOf(socket.username);
    if (idx > -1) {
      msg.reactions[emoji].splice(idx, 1);
      if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
    } else {
      msg.reactions[emoji].push(socket.username);
    }

    socket.emit('message_updated', { withUser, msg });
    if (withUser !== socket.username && users[withUser]?.socketId) {
      io.to(users[withUser].socketId).emit('message_updated', { withUser: socket.username, msg });
    }
  });

  socket.on('edit_message', ({ withUser, msgId, newText }) => {
    if (!socket.username || !newText.trim()) return;
    const chatId = getChatId(socket.username, withUser);
    const msg = (messages[chatId] || []).find(m => m.id === msgId && m.sender === socket.username && m.type === 'text');
    if (!msg) return;

    msg.content = newText.trim();
    msg.edited = true;

    socket.emit('message_updated', { withUser, msg });
    if (withUser !== socket.username && users[withUser]?.socketId) {
      io.to(users[withUser].socketId).emit('message_updated', { withUser: socket.username, msg });
    }
  });

  socket.on('delete_message', ({ withUser, msgId }) => {
    if (!socket.username) return;
    const chatId = getChatId(socket.username, withUser);
    if (!messages[chatId]) return;
    messages[chatId] = messages[chatId].filter(m => m.id !== msgId);

    socket.emit('message_deleted', { withUser, msgId });
    if (withUser !== socket.username && users[withUser]?.socketId) {
      io.to(users[withUser].socketId).emit('message_deleted', { withUser: socket.username, msgId });
    }
  });

  socket.on('call_user', ({ to, offer, isVideo }) => {
    const target = users[to];
    const caller = users[socket.username];
    if (target && target.online) {
      io.to(target.socketId).emit('incoming_call', {
        from: socket.username,
        callerName: caller ? caller.name : socket.username,
        offer,
        isVideo
      });
    } else {
      socket.emit('call_error', 'Пользователь сейчас не в сети');
    }
  });

  socket.on('answer_call', ({ to, answer }) => {
    if (users[to]?.socketId) io.to(users[to].socketId).emit('call_answered', { answer });
  });

  socket.on('ice_candidate', ({ to, candidate }) => {
    if (users[to]?.socketId) io.to(users[to].socketId).emit('ice_candidate', { candidate });
  });

  socket.on('end_call', ({ to }) => {
    if (users[to]?.socketId) io.to(users[to].socketId).emit('call_ended');
  });

  socket.on('disconnect', () => {
    if (socket.username && users[socket.username]) {
      users[socket.username].online = false;
      users[socket.username].lastSeen = 'был(а) в ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      io.emit('users_list', Object.values(users));
    }
  });
});

server.listen(PORT, () => console.log(`MolotGram running on ${PORT}`));
