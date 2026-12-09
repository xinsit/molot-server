const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// База данных в памяти
const db = {
    users: {},   // email -> user
    chats: {},   // chatId -> chat
    typing: {},  
    logs: []     // Логи для админки
};

const ADMIN_TOKEN = "SuperSecretMolotKey123"; // Ключ Дурова
const generateId = () => Math.random().toString(36).substr(2, 9);
const getTimestamp = () => Date.now();

function logAction(type, message, email = 'Система') {
    db.logs.push({ id: generateId(), type, message, email, timestamp: getTimestamp() });
    if (db.logs.length > 200) db.logs.shift(); // Храним только 200 последних
}

// --- АВТОРИЗАЦИЯ ---
app.get('/api/auth/check-username/:username', (req, res) => {
    const cleanUsername = req.params.username.replace('@', '').toLowerCase();
    if (cleanUsername.length < 5) return res.json({ available: false, error: 'Минимум 5 символов' });
    
    const isTaken = Object.values(db.users).find(u => u.username === cleanUsername);
    res.json({ available: !isTaken });
});

app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;
        if (db.users[email]) return res.status(400).json({ error: 'Почта занята' });
        
        const cleanUsername = username.replace('@', '').toLowerCase();
        if (cleanUsername.length < 5) return res.status(400).json({ error: 'Минимум 5 символов' });
        if (Object.values(db.users).find(u => u.username === cleanUsername)) return res.status(400).json({ error: 'Юзернейм занят' });

        db.users[email] = {
            email, password, name, username: cleanUsername,
            bio: 'Пользователь MolotGram', avatar: null, lastSeen: getTimestamp(), stars: 0,
            settings: { theme: 'dark', privacyLastSeen: 'everyone', privacyAvatar: 'everyone' }
        };

        // Создаем чат "Избранное"
        const savedChatId = `saved_${email}`;
        db.chats[savedChatId] = { id: savedChatId, type: 'saved', name: 'Избранное', members: [email], messages: [] };

        logAction('register', `Новый юзер: ${name} (@${cleanUsername})`, email);
        res.status(201).json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        const user = db.users[email];
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверный логин или пароль' });
        
        user.lastSeen = getTimestamp();
        logAction('login', `Вход в сеть`, email);
        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// --- ПРОФИЛЬ ---
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, username, bio, avatar, settings } = req.body;
        const user = db.users[email];
        if (!user) return res.status(404).json({ error: 'Нет юзера' });

        if (username && username !== user.username) {
            const cleanUsername = username.replace('@', '').toLowerCase();
            if (cleanUsername.length < 5) return res.status(400).json({ error: 'Минимум 5 символов' });
            if (Object.values(db.users).find(u => u.username === cleanUsername)) return res.status(400).json({ error: 'Этот юзернейм занят' });
            user.username = cleanUsername;
        }

        if (name) user.name = name;
        if (bio !== undefined) user.bio = bio;
        if (avatar !== undefined) user.avatar = avatar;
        if (settings) user.settings = { ...user.settings, ...settings };

        logAction('profile', `Обновил профиль`, email);
        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- ПОИСК ---
app.get('/api/users/search', (req, res) => {
    const q = req.query.q?.replace('@', '').toLowerCase();
    if (!q) return res.json([]);
    const results = Object.values(db.users).filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q)).slice(0, 10);
    res.json(results.map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar })));
});

// --- ЧАТЫ ---
app.get('/api/chats/:email', (req, res) => {
    try {
        const myChats = Object.values(db.chats).filter(c => c.members.includes(req.params.email));
        const result = myChats.map(c => {
            const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
            let unread = 0;
            c.messages.forEach(m => { if(m.senderEmail !== req.params.email && !m.isRead) unread++; });
            
            if (c.type === 'private') {
                const partner = db.users[c.members.find(m => m !== req.params.email)];
                return { ...c, name: partner ? partner.name : 'Удален', avatar: partner ? partner.avatar : null, lastMessage: lastMsg, unread };
            }
            return { ...c, lastMessage: lastMsg, unread };
        });
        res.json(result.sort((a, b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0)));
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/chats/create-private', (req, res) => {
    const { creatorEmail, targetEmail } = req.body;
    const chatId = [creatorEmail, targetEmail].sort().join('_');
    if (!db.chats[chatId]) {
        db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail], messages: [] };
        logAction('chat', `Создал личный чат`, creatorEmail);
    }
    res.json({ success: true, chatId });
});

// --- СООБЩЕНИЯ ---
app.get('/api/messages/:chatId', (req, res) => {
    const chat = db.chats[req.params.chatId];
    if (chat) {
        chat.messages.forEach(msg => { if (msg.senderEmail !== req.query.email) msg.isRead = true; });
        res.json(chat);
    } else res.status(404).json({ error: 'Нет чата' });
});

app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text, type, media } = req.body;
        const chat = db.chats[chatId];
        const user = db.users[senderEmail];
        if (!chat || !user) return res.status(404).json({ error: 'Нет данных' });

        const newMessage = {
            id: generateId(), senderEmail, senderName: user.name, text, type: type || 'text', media,
            reactions: {}, comments: [], isRead: false, timestamp: getTimestamp()
        };
        chat.messages.push(newMessage);
        
        logAction('message', `Отправил сообщение`, senderEmail);
        res.status(201).json({ success: true, message: newMessage });
    } catch (e) { res.status(500).json({ error: 'Ошибка' }); }
});

// --- АДМИНКА ---
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Нет доступа' });
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: 'Не Дуров' });
    if (db.users[targetEmail]) {
        db.users[targetEmail].stars = (db.users[targetEmail].stars || 0) + parseInt(amount);
        logAction('admin', `Выдал ${amount} звезд`, targetEmail);
        res.json({ success: true });
    } else {
        res.status(404).json({ error: 'Юзер не найден' });
    }
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.listen(PORT, () => console.log(`[MolotGram] Server on ${PORT}`));