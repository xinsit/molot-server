const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 2e7 });
const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = "SuperSecretMolotKey123";

app.use(express.json({ limit: '20mb' }));
app.use(express.static(__dirname));

const db = {
    users: {},
    chats: {},
    messages: {},
    gifts: {
        'rose': { name: 'Роза', emoji: '🌹', price: 15, stock: 15 },
        'doll': { name: 'Кукла', emoji: '🪆', price: 50, stock: 5 }
    },
    purchases: [],
    logs: [],
    onlineUsers: {}
};

const getTime = () => Date.now();
const clean = (s) => !s ? '' : s.toString().replace(/</g,"&lt;").replace(/>/g,"&gt;");

function getIP(req) {
    const fwd = req.headers['x-forwarded-for'];
    return fwd ? fwd.split(',')[0].trim() : req.socket.remoteAddress || 'Unknown';
}

// SOCKET.IO (Мгновенные сообщения, звонки, онлайн)
io.on('connection', (socket) => {
    socket.on('login', ({ username, name, avatar, bio }) => {
        const un = username.trim().toLowerCase();
        if (!/^[a-z0-9_]{5,32}$/.test(un)) return socket.emit('system_error', 'Неверный юзернейм');

        if (!db.users[un]) {
            db.users[un] = { 
                username: un, name: name || un, avatar: avatar || '', 
                bio: bio || 'В сети MolotGram', online: false, 
                lastSeen: 'давно', stars: 100 // Даем 100 звезд при входе
            };
            const savedId = `saved__${un}`;
            db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [un] };
            db.messages[savedId] = [];
        } else {
            if (name) db.users[un].name = name;
            if (bio !== undefined) db.users[un].bio = bio;
            if (avatar !== undefined) db.users[un].avatar = avatar;
        }

        socket.username = un;
        socket.emit('login_success', db.users[un]);
        io.emit('users_list', Object.values(db.users));
    });

    socket.on('user_connected', () => {
        if (socket.username && db.users[socket.username]) {
            db.onlineUsers[socket.username] = socket.id;
            db.users[socket.username].online = true;
            db.users[socket.username].lastSeen = 'в сети';
            io.emit('users_list', Object.values(db.users));
        }
    });

    socket.on('update_profile', (data) => {
        const u = db.users[socket.username];
        if (!u) return;
        if (data.name) u.name = data.name;
        if (data.bio !== undefined) u.bio = data.bio;
        if (data.avatar !== undefined) u.avatar = data.avatar;
        socket.emit('login_success', u);
        io.emit('users_list', Object.values(db.users));
    });

    // ЧАТЫ
    socket.on('get_chats', () => {
        if (!socket.username) return;
        const myChats = Object.values(db.chats).filter(c => c.members.includes(socket.username));
        const formatted = myChats.map(c => {
            const msgs = db.messages[c.id] || [];
            let data = { ...c, lastMessage: msgs[msgs.length - 1] };
            if (c.type === 'private') {
                const partner = db.users[c.members.find(m => m !== socket.username)];
                if (partner) { data.name = partner.name; data.online = partner.online; data.avatar = partner.avatar; }
            }
            return data;
        });
        socket.emit('chats_list', formatted);
    });

    socket.on('create_private', ({ targetUser }) => {
        if (!socket.username) return;
        const chatId = [socket.username, targetUser].sort().join('__');
        if (!db.chats[chatId]) {
            db.chats[chatId] = { id: chatId, type: 'private', members: [socket.username, targetUser] };
            db.messages[chatId] = [];
        }
        socket.emit('chat_created', chatId);
    });

    socket.on('create_group', ({ type, name }) => {
        if (!socket.username) return;
        const chatId = `chat_${uuidv4()}`;
        db.chats[chatId] = { id: chatId, type, name, members: [socket.username], admins: [socket.username] };
        db.messages[chatId] = [];
        socket.emit('chat_created', chatId);
    });

    // СООБЩЕНИЯ (Мгновенная доставка через сокеты)
    socket.on('get_messages', ({ chatId }) => {
        if (!db.chats[chatId]) return;
        socket.emit('chat_history', { chatId, messages: db.messages[chatId] || [] });
    });

    socket.on('send_message', ({ chatId, text, replyTo }) => {
        if (!socket.username || !db.chats[chatId]) return;
        const chat = db.chats[chatId];
        
        const msg = {
            id: uuidv4(), sender: socket.username, senderName: db.users[socket.username].name,
            text: clean(text), replyTo: replyTo || null, reactions: {}, timestamp: getTime()
        };
        db.messages[chatId].push(msg);

        // Мгновенная рассылка всем участникам
        chat.members.forEach(member => {
            if (db.onlineUsers[member]) {
                io.to(db.onlineUsers[member]).emit('new_message', { chatId, message: msg });
            }
        });
    });

    socket.on('react_message', ({ chatId, msgId, emoji }) => {
        const msg = db.messages[chatId]?.find(m => m.id === msgId);
        if (!msg) return;
        if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
        const idx = msg.reactions[emoji].indexOf(socket.username);
        if (idx > -1) msg.reactions[emoji].splice(idx, 1);
        else msg.reactions[emoji].push(socket.username);

        const chat = db.chats[chatId];
        chat.members.forEach(member => {
            if (db.onlineUsers[member]) io.to(db.onlineUsers[member]).emit('message_updated', { chatId, msg });
        });
    });

    socket.on('delete_message', ({ chatId, msgId }) => {
        if (!db.messages[chatId]) return;
        db.messages[chatId] = db.messages[chatId].filter(m => m.id !== msgId);
        const chat = db.chats[chatId];
        chat.members.forEach(member => {
            if (db.onlineUsers[member]) io.to(db.onlineUsers[member]).emit('message_deleted', { chatId, msgId });
        });
    });

    // ПОДАРКИ
    socket.on('buy_gift', ({ giftId }) => {
        if (!socket.username) return;
        const user = db.users[socket.username];
        const gift = db.gifts[giftId];
        
        if (!gift) return socket.emit('system_error', 'Такого подарка нет');
        if (gift.stock <= 0) return socket.emit('system_error', 'Подарки кончились!');
        if (user.stars < gift.price) return socket.emit('system_error', 'Недостаточно звезд!');

        user.stars -= gift.price;
        gift.stock--;
        db.purchases.push({ id: uuidv4(), username: socket.username, giftId, time: getTime() });

        socket.emit('gift_bought', { gift, user });
        io.emit('users_list', Object.values(db.users));
        socket.emit('gifts_updated', db.gifts);
    });

    socket.on('get_gifts', () => {
        socket.emit('gifts_updated', db.gifts);
    });

    // ЗВОНКИ (WebRTC)
    socket.on('call_user', ({ to, offer, isVideo }) => {
        const target = db.users[to];
        if (target && db.onlineUsers[to]) {
            io.to(db.onlineUsers[to]).emit('incoming_call', {
                from: socket.username, callerName: db.users[socket.username].name, offer, isVideo
            });
        }
    });
    socket.on('answer_call', ({ to, answer }) => {
        if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('call_answered', { answer });
    });
    socket.on('ice_candidate', ({ to, candidate }) => {
        if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('ice_candidate', { candidate });
    });
    socket.on('end_call', ({ to }) => {
        if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('call_ended');
    });

    socket.on('disconnect', () => {
        if (socket.username && db.users[socket.username]) {
            db.users[socket.username].online = false;
            db.users[socket.username].lastSeen = 'был(а) недавно';
            delete db.onlineUsers[socket.username];
            io.emit('users_list', Object.values(db.users));
        }
    });
});

// СТАТИКА
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

server.listen(PORT, () => console.log(`Server started on ${PORT}`));