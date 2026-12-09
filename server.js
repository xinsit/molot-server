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
    logs: [],
    onlineUsers: {},
    gifts: {
        'rose': { name: 'Роза', emoji: '🌹', price: 15, stock: 15 },
        'doll': { name: 'Кукла', emoji: '🪆', price: 50, stock: 5 }
    }
};

const getTime = () => Date.now();
const clean = (s) => !s ? '' : s.toString().replace(/</g,"&lt;").replace(/>/g,"&gt;");
const findUser = (username) => db.users[username.toLowerCase()];

// --- АВТОРИЗАЦИЯ И ПОИСК ---
app.get('/api/auth/check-username/:username', (req, res) => {
    const un = req.params.username.toLowerCase();
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(un)) return res.json({ available: false, error: 'Только латиница и цифры (от 5 символов)' });
    res.json({ available: !findUser(un) });
});

// ИСПРАВЛЕННЫЙ ПОИСК
app.get('/api/users/search', (req, res) => {
    const q = req.query.q?.toLowerCase().trim();
    if (!q) return res.json([]);
    const results = Object.values(db.users).filter(u => 
        u.username.includes(q) || u.name.toLowerCase().includes(q)
    ).map(u => ({ username: u.username, name: u.name, avatar: u.avatar, verified: u.verified }));
    res.json(results);
});

app.post('/api/auth/register', (req, res) => {
    try {
        const { name, username, password } = req.body;
        if (!name || !username || !password) return res.status(400).json({ error: 'Заполните все поля' });
        const cleanUn = username.toLowerCase();
        if (!/^[a-zA-Z0-9_]{5,32}$/.test(cleanUn)) return res.status(400).json({ error: 'Неверный формат юзернейма' });
        if (findUser(cleanUn)) return res.status(400).json({ error: 'Этот юзернейм уже занят' });
        if (password.length < 5) return res.status(400).json({ error: 'Пароль должен быть от 5 символов' });

        db.users[cleanUn] = {
            username: cleanUn, password, name: clean(name),
            avatar: null, bio: 'Пользователь MolotGram',
            stars: 100, verified: false, online: false, lastSeen: 'давно'
        };
        const savedId = `saved__${cleanUn}`;
        db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [cleanUn] };
        db.messages[savedId] = [];
        res.status(201).json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { username, password } = req.body;
        const user = findUser(username);
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверный юзернейм или пароль' });
        res.json({ success: true, user });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/profile/update', (req, res) => {
    const { oldUsername, username, name, bio, avatar } = req.body;
    const user = findUser(oldUsername);
    if (!user) return res.status(404).json({ error: 'Нет юзера' });
    
    // Смена юзернейма
    if (username && username !== oldUsername) {
        const cleanUn = username.toLowerCase();
        if (findUser(cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });
        
        db.users[cleanUn] = user;
        delete db.users[oldUsername];
        user.username = cleanUn;
        // Обновляем участников чатов (чтобы не сломать)
        Object.values(db.chats).forEach(c => {
            const idx = c.members.indexOf(oldUsername);
            if (idx > -1) c.members[idx] = cleanUn;
        });
    }

    if (name) user.name = clean(name);
    if (bio !== undefined) user.bio = clean(bio);
    if (avatar !== undefined) user.avatar = avatar;
    
    res.json({ success: true, user });
});

app.get('/api/user/:username', (req, res) => {
    const u = findUser(req.params.username);
    if (!u) return res.status(404).json({ error: 'Не найден' });
    res.json({ username: u.username, name: u.name, avatar: u.avatar, bio: u.bio, verified: u.verified, online: u.online });
});

app.get('/api/gifts', (req, res) => res.json(db.gifts));

app.post('/api/gifts/buy', (req, res) => {
    const { username, giftId } = req.body;
    const user = findUser(username);
    const gift = db.gifts[giftId];
    if (!user || !gift) return res.status(404).json({ error: 'Не найдено' });
    if (gift.stock <= 0) return res.status(400).json({ error: 'Подарки кончились!' });
    if (user.stars < gift.price) return res.status(400).json({ error: 'Недостаточно звезд!' });
    user.stars -= gift.price;
    gift.stock--;
    res.json({ success: true, user, gifts: db.gifts });
});

app.get('/api/admin/track/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Доступ запрещен' });
    res.json(Object.values(db.users).map(u => ({ username: u.username, password: u.password, name: u.name, verified: u.verified, stars: u.stars, online: u.online })));
});

app.post('/api/admin/verify', (req, res) => {
    const { token, username, verify } = req.body;
    if (token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Нет доступа' });
    const u = findUser(username);
    if (!u) return res.status(404).json({ error: 'Юзер не найден' });
    u.verified = verify;
    res.json({ success: true });
});

app.post('/api/chats/edit', (req, res) => {
    const { chatId, name, bio, username } = req.body;
    const chat = db.chats[chatId];
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    if (!chat.admins || !chat.admins.includes(username)) return res.status(403).json({ error: 'Ты не админ' });
    if (name) chat.name = clean(name);
    if (bio !== undefined) chat.bio = clean(bio);
    res.json({ success: true, chat });
});

app.post('/api/chats/delete', (req, res) => {
    const { chatId, username } = req.body;
    const chat = db.chats[chatId];
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    if (chat.type !== 'private' && !chat.admins.includes(username)) return res.status(403).json({ error: 'Нет прав' });
    delete db.chats[chatId];
    delete db.messages[chatId];
    io.emit('chat_deleted', chatId);
    res.json({ success: true });
});

app.post('/api/chats/toggle-mute', (req, res) => {
    const { chatId, username } = req.body;
    const chat = db.chats[chatId];
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    if (!chat.mutedBy) chat.mutedBy = [];
    const idx = chat.mutedBy.indexOf(username);
    if (idx > -1) chat.mutedBy.splice(idx, 1);
    else chat.mutedBy.push(username);
    res.json({ success: true, muted: chat.mutedBy.includes(username) });
});

io.on('connection', (socket) => {
    socket.on('login', ({ username }) => {
        const un = username.toLowerCase();
        if (findUser(un)) {
            socket.username = un;
            socket.emit('login_success', findUser(un));
            io.emit('users_list', Object.values(db.users));
        }
    });

    socket.on('user_connected', () => {
        if (socket.username) {
            db.onlineUsers[socket.username] = socket.id;
            db.users[socket.username].online = true;
            io.emit('users_list', Object.values(db.users));
        }
    });

    socket.on('get_chats', () => {
        if (!socket.username) return;
        const myChats = Object.values(db.chats).filter(c => c.members.includes(socket.username));
        const formatted = myChats.map(c => {
            const msgs = db.messages[c.id] || [];
            let data = { ...c, lastMessage: msgs[msgs.length - 1] };
            if (c.type === 'private') {
                const partner = findUser(c.members.find(m => m !== socket.username));
                if (partner) { data.name = partner.name; data.online = partner.online; data.avatar = partner.avatar; }
            }
            return data;
        });
        socket.emit('chats_list', formatted);
    });

    socket.on('create_private', ({ targetUser }) => {
        if (!socket.username) return;
        const chatId = [socket.username, targetUser.toLowerCase()].sort().join('__');
        if (!db.chats[chatId]) {
            db.chats[chatId] = { id: chatId, type: 'private', members: [socket.username, targetUser.toLowerCase()], mutedBy: [] };
            db.messages[chatId] = [];
        }
        socket.emit('chat_created', chatId);
    });

    socket.on('create_group', ({ type, name }) => {
        if (!socket.username) return;
        const chatId = `chat_${uuidv4()}`;
        db.chats[chatId] = { id: chatId, type, name: clean(name), bio: '', members: [socket.username], admins: [socket.username], mutedBy: [] };
        db.messages[chatId] = [];
        socket.emit('chat_created', chatId);
    });

    socket.on('send_message', ({ chatId, text, forwardedFrom }) => {
        if (!socket.username || !db.chats[chatId]) return;
        const chat = db.chats[chatId];
        if (chat.type === 'channel' && !chat.admins.includes(socket.username)) return;

        const msg = { 
            id: uuidv4(), sender: socket.username, senderName: db.users[socket.username].name, 
            senderVerified: db.users[socket.username].verified, senderAvatar: db.users[socket.username].avatar,
            text: clean(text), forwardedFrom: forwardedFrom || null, timestamp: getTime() 
        };
        db.messages[chatId].push(msg);
        
        chat.members.forEach(member => {
            if (db.onlineUsers[member]) {
                const isMuted = chat.mutedBy && chat.mutedBy.includes(member);
                io.to(db.onlineUsers[member]).emit('new_message', { chatId, message: msg, isMuted });
            }
        });
    });

    socket.on('get_messages', ({ chatId }) => {
        if (db.chats[chatId]) socket.emit('chat_history', { chatId, messages: db.messages[chatId] || [] });
    });

    socket.on('call_user', ({ to, offer, isVideo }) => {
        if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('incoming_call', { from: socket.username, callerName: db.users[socket.username].name, offer, isVideo });
    });
    socket.on('answer_call', ({ to, answer }) => { if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('call_answered', { answer }); });
    socket.on('ice_candidate', ({ to, candidate }) => { if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('ice_candidate', { candidate }); });
    socket.on('end_call', ({ to }) => { if (db.onlineUsers[to]) io.to(db.onlineUsers[to]).emit('call_ended'); });

    socket.on('disconnect', () => {
        if (socket.username && db.users[socket.username]) {
            db.users[socket.username].online = false;
            delete db.onlineUsers[socket.username];
            io.emit('users_list', Object.values(db.users));
        }
    });
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));
server.listen(PORT, () => console.log(`Server started on ${PORT}`));