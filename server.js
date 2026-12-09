const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require("socket.io");
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = "SuperSecretMolotKey123"; // Твой ключ

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

const db = { users: {}, chats: {}, messages: {}, sessions: {}, onlineUsers: {}, logs: [] };
const getTimestamp = () => Date.now();
const sanitizeHTML = (str) => !str ? '' : str.toString().replace(/</g,"&lt;").replace(/>/g,"&gt;");
const findUser = (email) => db.users[email];
const findUserByUsername = (un) => Object.values(db.users).find(u => u.username === un.replace('@','').toLowerCase());

function getIP(req) {
    const fwd = req.headers['x-forwarded-for'];
    return fwd ? fwd.split(',')[0].trim() : req.socket.remoteAddress || 'Неизвестно';
}

io.on("connection", (socket) => {
    socket.on("user_connected", (email) => {
        if (findUser(email)) {
            db.onlineUsers[email] = socket.id;
            db.users[email].isOnline = true;
            db.users[email].lastSeen = getTimestamp();
            io.emit("update_online_status", { email, isOnline: true });
        }
    });
    socket.on("call_user", (data) => {
        const s = db.onlineUsers[data.userToCall];
        if (s) io.to(s).emit("incoming_call", { signal: data.signalData, from: data.from, name: data.name });
    });
    socket.on("answer_call", (data) => {
        const s = db.onlineUsers[data.to];
        if (s) io.to(s).emit("call_accepted", data.signal);
    });
    socket.on("end_call", (data) => {
        const s = db.onlineUsers[data.to];
        if (s) io.to(s).emit("call_ended");
    });
    socket.on("disconnect", () => {
        let disconnectedEmail = null;
        for (const [email, sid] of Object.entries(db.onlineUsers)) {
            if (sid === socket.id) { disconnectedEmail = email; delete db.onlineUsers[email]; break; }
        }
        if (disconnectedEmail && db.users[disconnectedEmail]) {
            db.users[disconnectedEmail].isOnline = false;
            db.users[disconnectedEmail].lastSeen = getTimestamp();
            io.emit("update_online_status", { email: disconnectedEmail, isOnline: false, lastSeen: getTimestamp() });
        }
    });
});

// АВТОРИЗАЦИЯ
app.get('/api/auth/check-username/:username', (req, res) => {
    const clean = req.params.username.replace('@','').toLowerCase();
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(clean)) return res.json({ available: false, error: 'Только англ. буквы, цифры, _ (5-32)' });
    res.json({ available: !findUserByUsername(clean) });
});

app.post('/api/auth/register', (req, res) => {
    const { email, password, name, username } = req.body;
    if (findUser(email)) return res.status(400).json({ error: 'Почта занята' });
    const cleanUn = username.replace('@','').toLowerCase();
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(cleanUn)) return res.status(400).json({ error: 'Неверный формат юзернейма' });
    if (findUserByUsername(cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });

    db.users[email] = { email, password, name: sanitizeHTML(name), username: cleanUn, bio: 'В сети MolotGram', avatar: null, stars: 100, isOnline: false, lastSeen: getTimestamp() };
    const savedId = `saved_${email}`;
    db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [email] };
    db.messages[savedId] = [];
    res.status(201).json({ success: true });
});

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    const user = findUser(email);
    if (!user || user.password !== password) return res.status(401).json({ error: 'Неверная почта или пароль' });

    const sessionId = uuidv4();
    db.sessions[sessionId] = { id: sessionId, email, ip: getIP(req), device: req.headers['user-agent'] || 'Unknown', createdAt: getTimestamp() };
    res.json({ success: true, user, sessionId });
});

// ПРОФИЛЬ
app.post('/api/profile/update', (req, res) => {
    const { email, name, bio } = req.body;
    const user = findUser(email);
    if (!user) return res.status(404).json({ error: 'Нет юзера' });
    if (name) user.name = sanitizeHTML(name);
    if (bio) user.bio = sanitizeHTML(bio);
    res.json({ success: true, user });
});

app.get('/api/sessions/:email', (req, res) => {
    const userSessions = Object.values(db.sessions).filter(s => s.email === req.params.email);
    res.json(userSessions);
});

// ЧАТЫ, ГРУППЫ И КАНАЛЫ
app.get('/api/users/search', (req, res) => {
    const q = req.query.q?.toLowerCase();
    if (!q) return res.json([]);
    res.json(Object.values(db.users).filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q)).map(u => ({ email: u.email, name: u.name, username: u.username })));
});

app.get('/api/chats/:email', (req, res) => {
    const myChats = Object.values(db.chats).filter(c => c.members.includes(req.params.email));
    const formatted = myChats.map(c => {
        const msgs = db.messages[c.id] || [];
        let data = { ...c, lastMessage: msgs[msgs.length - 1] };
        if (c.type === 'private') {
            const partner = findUser(c.members.find(m => m !== req.params.email));
            if (partner) { data.name = partner.name; data.isOnline = partner.isOnline; }
        }
        return data;
    });
    res.json(formatted.sort((a,b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0)));
});

app.post('/api/chats/create-private', (req, res) => {
    const { creatorEmail, targetEmail } = req.body;
    const chatId = [creatorEmail, targetEmail].sort().join('_');
    if (!db.chats[chatId]) { db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail] }; db.messages[chatId] = []; }
    res.json({ success: true, chatId });
});

// СОЗДАНИЕ ГРУПП И КАНАЛОВ
app.post('/api/chats/create-group', (req, res) => {
    const { creatorEmail, type, name } = req.body;
    const chatId = `chat_${uuidv4()}`;
    db.chats[chatId] = { 
        id: chatId, type: type || 'group', name: sanitizeHTML(name), 
        members: [creatorEmail], admins: [creatorEmail] 
    };
    db.messages[chatId] = [];
    res.json({ success: true, chatId });
});

// СООБЩЕНИЯ (С ОТВЕТАМИ)
app.get('/api/messages/:chatId', (req, res) => {
    const chat = db.chats[req.params.chatId];
    if (!chat) return res.status(404).json({ error: 'Нет чата' });
    res.json({ chat, messages: db.messages[req.params.chatId] || [] });
});

app.post('/api/messages/send', (req, res) => {
    const { chatId, senderEmail, text, type, media, replyTo } = req.body;
    const user = findUser(senderEmail);
    const chat = db.chats[chatId];
    
    if (!chat || !user) return res.status(404).json({ error: 'Ошибка' });
    if (chat.type === 'channel' && !chat.admins.includes(senderEmail)) return res.status(403).json({ error: 'Только админы' });

    const msg = { 
        id: uuidv4(), senderEmail, senderName: user.name, 
        text: text ? sanitizeHTML(text) : null, 
        type: type || 'text', media: media || null, replyTo: replyTo || null,
        reactions: {}, timestamp: getTimestamp() 
    };
    db.messages[chatId].push(msg);
    res.status(201).json({ success: true, message: msg });
});

// РЕАКЦИИ
app.post('/api/messages/react', (req, res) => {
    const { chatId, messageId, email, emoji } = req.body;
    const msgs = db.messages[chatId];
    if (!msgs) return res.status(404).json({ error: 'Нет чата' });

    const msg = msgs.find(m => m.id === messageId);
    if (!msg) return res.status(404).json({ error: 'Нет сообщения' });

    if (!msg.reactions) msg.reactions = {};
    if (!msg.reactions[emoji]) msg.reactions[emoji] = [];

    const idx = msg.reactions[emoji].indexOf(email);
    if (idx === -1) msg.reactions[emoji].push(email);
    else { msg.reactions[emoji].splice(idx, 1); if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji]; }

    res.json({ success: true, reactions: msg.reactions });
});

// УДАЛЕНИЕ
app.post('/api/messages/delete', (req, res) => {
    const { chatId, messageId, email } = req.body;
    const msgs = db.messages[chatId];
    if (!msgs) return res.status(404).json({ error: 'Нет сообщений' });

    const idx = msgs.findIndex(m => m.id === messageId);
    if (idx === -1) return res.status(404).json({ error: 'Нет сообщения' });

    msgs.splice(idx, 1);
    res.json({ success: true });
});

// АДМИНКА
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Нет доступа' });
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: 'Не Дуров' });
    if (db.users[targetEmail]) { db.users[targetEmail].stars += parseInt(amount); res.json({ success: true }); }
    else res.status(404).json({ error: 'Нет юзера' });
});

// СТАТИКА И ЗАПУСК
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

server.listen(PORT, () => console.log(`Server started on ${PORT}`));