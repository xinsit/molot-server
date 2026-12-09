const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

const db = { users: {}, chats: {}, logs: [] };
const ADMIN_TOKEN = "SuperSecretMolotKey123";
const generateId = () => Math.random().toString(36).substr(2, 9);
const getTimestamp = () => Date.now();
const sanitize = (str) => str ? str.replace(/</g, "&lt;").replace(/>/g, "&gt;") : '';

function logAction(type, message, email = 'System') {
    db.logs.push({ id: generateId(), type, message, email, timestamp: getTimestamp() });
    if (db.logs.length > 300) db.logs.shift();
}

// --- СИГНАЛЬНЫЙ СЕРВЕР ДЛЯ ЗВОНКОВ ---
io.on("connection", (socket) => {
    socket.on("join", (email) => { socket.join(email); });
    socket.on("callUser", (data) => { io.to(data.userToCall).emit("callUser", data); });
    socket.on("answerCall", (data) => { io.to(data.to).emit("callAccepted", data.signal); });
    socket.on("endCall", (data) => { io.to(data.to).emit("callEnded"); });
});

// --- API АВТОРИЗАЦИИ ---
app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;
        if (!email || !password || !name || !username) return res.status(400).json({ error: 'Все поля обязательны' });
        if (db.users[email]) return res.status(400).json({ error: 'Почта занята' });

        const cleanUn = username.replace('@', '').toLowerCase();
        if (cleanUn.length < 5) return res.status(400).json({ error: 'Юзернейм от 5 символов' });
        if (Object.values(db.users).find(u => u.username === cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });

        db.users[email] = { email, password, name: sanitize(name), username: cleanUn, bio: 'В сети MolotGram', avatar: null, lastSeen: getTimestamp(), theme: 'dark' };
        
        const savedId = `saved_${email}`;
        db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [email], messages: [] };

        logAction('register', `Новый юзер: ${name} (@${cleanUn})`, email);
        res.status(201).json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        const user = db.users[email];
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверная почта или пароль' });
        
        user.lastSeen = getTimestamp();
        logAction('login', `Вход в систему`, email);
        res.json({ success: true, user });
    } catch (e) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, bio, theme } = req.body;
        const user = db.users[email];
        if (!user) return res.status(404).json({ error: 'Нет юзера' });

        if (name) user.name = sanitize(name);
        if (bio !== undefined) user.bio = sanitize(bio);
        if (theme) user.theme = theme;

        res.json({ success: true, user });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

// --- API ЧАТОВ ---
app.get('/api/chats/:email', (req, res) => {
    try {
        const userChats = Object.values(db.chats).filter(c => c.members.includes(req.params.email));
        const formatted = userChats.map(c => {
            const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
            if (c.type === 'private') {
                const partner = db.users[c.members.find(m => m !== req.params.email)];
                return { ...c, name: partner ? partner.name : 'Удален', avatar: partner ? partner.avatar : null, lastMessage: lastMsg };
            }
            return { ...c, lastMessage: lastMsg };
        });
        res.json(formatted.sort((a, b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0)));
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/chats/create-private', (req, res) => {
    try {
        const { creatorEmail, targetEmail } = req.body;
        const chatId = [creatorEmail, targetEmail].sort().join('_');
        if (!db.chats[chatId]) db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail], messages: [] };
        res.json({ success: true, chatId });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

app.get('/api/users/search', (req, res) => {
    try {
        const q = req.query.q?.replace('@', '').toLowerCase();
        if (!q) return res.json([]);
        const results = Object.values(db.users)
            .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
            .slice(0, 10)
            .map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar }));
        res.json(results);
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

// --- API СООБЩЕНИЙ ---
app.get('/api/messages/:chatId', (req, res) => {
    try {
        const chat = db.chats[req.params.chatId];
        if (chat) {
            if (req.query.email) chat.messages.forEach(msg => { if (msg.senderEmail !== req.query.email) msg.isRead = true; });
            res.json(chat);
        } else res.status(404).json({ error: 'Нет чата' });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text } = req.body;
        const chat = db.chats[chatId];
        const user = db.users[senderEmail];
        if (!chat || !user) return res.status(404).json({ error: 'Ошибка данных' });

        const msg = { id: generateId(), senderEmail, senderName: user.name, text: sanitize(text), timestamp: getTimestamp() };
        chat.messages.push(msg);
        res.status(201).json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

// --- АДМИНКА ---
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Доступ запрещен' });
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: 'Не Дуров' });
    if (db.users[targetEmail]) {
        db.users[targetEmail].stars = (db.users[targetEmail].stars || 0) + parseInt(amount);
        res.json({ success: true });
    } else {
        res.status(404).json({ error: 'Пользователь не найден' });
    }
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

server.listen(PORT, () => console.log(`Server started on port ${PORT}`));