const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

const db = {
    users: {},       
    chats: {},       
    typingStatus: {},
    logs: [],        
    adminToken: "SuperSecretMolotKey123" 
};

const generateId = () => Math.random().toString(36).substr(2, 9);
const getTimestamp = () => Date.now();
const sanitizeInput = (str) => {
    if (!str) return '';
    return str.replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

function logAction(type, message, email = 'System') {
    const logEntry = { id: generateId(), type, message, email, timestamp: getTimestamp() };
    db.logs.push(logEntry);
    if (db.logs.length > 500) db.logs.shift(); 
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
        let { email, password, name, username } = req.body;
        if (!email || !password || !name || !username) return res.status(400).json({ error: 'Все поля обязательны' });
        if (db.users[email]) return res.status(400).json({ error: 'Почта уже зарегистрирована' });
        
        const cleanUsername = username.replace('@', '').toLowerCase();
        if (cleanUsername.length < 5) return res.status(400).json({ error: 'Юзернейм должен быть не менее 5 символов' });
        if (Object.values(db.users).find(u => u.username === cleanUsername)) return res.status(400).json({ error: 'Этот юзернейм уже занят' });

        db.users[email] = {
            email, password, name: sanitizeInput(name), username: cleanUsername,
            bio: 'Пользователь MolotGram', avatar: null, lastSeen: getTimestamp(), stars: 0,
            settings: { theme: 'dark', privacyLastSeen: 'everyone', privacyAvatar: 'everyone', notifications: true },
            createdAt: getTimestamp()
        };

        const savedChatId = `saved_${email}`;
        db.chats[savedChatId] = { id: savedChatId, type: 'saved', name: 'Избранное', members: [email], messages: [], pinned: null };

        logAction('register', `Новый пользователь: ${name} (@${cleanUsername})`, email);
        res.status(201).json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) return res.status(400).json({ error: 'Введите почту и пароль' });
        const user = db.users[email];
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверный логин или пароль' });
        user.lastSeen = getTimestamp();
        logAction('login', `Успешный вход`, email);
        res.json({ success: true, user });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// --- ПРОФИЛЬ ---
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, username, bio, avatar, settings } = req.body;
        const user = db.users[email];
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (username && username !== user.username) {
            const cleanUsername = username.replace('@', '').toLowerCase();
            if (cleanUsername.length < 5) return res.status(400).json({ error: 'Слишком короткий юзернейм' });
            if (Object.values(db.users).find(u => u.username === cleanUsername)) return res.status(400).json({ error: 'Юзернейм уже занят' });
            user.username = cleanUsername;
        }
        if (name) user.name = sanitizeInput(name);
        if (bio !== undefined) user.bio = sanitizeInput(bio);
        if (avatar !== undefined) user.avatar = avatar;
        if (settings) user.settings = { ...user.settings, ...settings };

        logAction('profile', `Обновление профиля`, email);
        res.json({ success: true, user });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- ПОИСК И ЧАТЫ ---
app.get('/api/users/search', (req, res) => {
    const q = req.query.q?.replace('@', '').toLowerCase();
    if (!q || q.length < 2) return res.json([]);
    const results = Object.values(db.users).filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q)).slice(0, 20).map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar, lastSeen: u.lastSeen }));
    res.json(results);
});

app.get('/api/chats/:email', (req, res) => {
    try {
        const myChats = Object.values(db.chats).filter(c => c.members.includes(req.params.email));
        const formattedChats = myChats.map(c => {
            const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
            let unreadCount = 0;
            c.messages.forEach(m => { if (m.senderEmail !== req.params.email && !m.isRead) unreadCount++; });
            
            if (c.type === 'private') {
                const partner = db.users[c.members.find(m => m !== req.params.email)];
                return { ...c, name: partner ? partner.name : 'Удален', avatar: partner ? partner.avatar : null, lastMessage: lastMsg, unread: unreadCount };
            }
            return { ...c, lastMessage: lastMsg, unread: unreadCount };
        });
        formattedChats.sort((a, b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0));
        res.json(formattedChats);
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/chats/create-private', (req, res) => {
    const { creatorEmail, targetEmail } = req.body;
    if (!db.users[creatorEmail] || !db.users[targetEmail]) return res.status(404).json({ error: 'Пользователь не найден' });
    const chatId = [creatorEmail, targetEmail].sort().join('_');
    if (!db.chats[chatId]) {
        db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail], messages: [], pinned: null, createdAt: getTimestamp() };
        logAction('chat', `Создан чат`, creatorEmail);
    }
    res.json({ success: true, chatId });
});

app.post('/api/chats/create-group', (req, res) => {
    const { creatorEmail, groupName } = req.body;
    if (!groupName) return res.status(400).json({ error: 'Введите название' });
    const chatId = `group_${generateId()}`;
    db.chats[chatId] = { id: chatId, type: 'group', name: sanitizeInput(groupName), avatar: null, members: [creatorEmail], admins: [creatorEmail], messages: [], pinned: null, createdAt: getTimestamp() };
    res.json({ success: true, chatId });
});

// --- СООБЩЕНИЯ ---
app.get('/api/messages/:chatId', (req, res) => {
    const chat = db.chats[req.params.chatId];
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    if (req.query.email) {
        chat.messages.forEach(msg => { if (msg.senderEmail !== req.query.email) msg.isRead = true; });
    }
    res.json(chat);
});

app.post('/api/messages/send', (req, res) => {
    const { chatId, senderEmail, text, type, media } = req.body;
    const chat = db.chats[chatId];
    const user = db.users[senderEmail];
    if (!chat || !user) return res.status(404).json({ error: 'Ошибка' });

    const newMessage = {
        id: generateId(), senderEmail, senderName: user.name, senderAvatar: user.avatar,
        text: text ? sanitizeInput(text) : null, type: type || 'text', media: media || null,
        reactions: {}, comments: [], isRead: false, timestamp: getTimestamp(), isEdited: false
    };
    chat.messages.push(newMessage);
    if (chat.messages.length > 1000) chat.messages.shift();
    
    logAction('message', `Сообщение`, senderEmail);
    res.status(201).json({ success: true, message: newMessage });
});

// --- СТАТУСЫ ---
app.post('/api/typing', (req, res) => {
    db.typingStatus[req.body.chatId] = { email: req.body.email, timestamp: getTimestamp() };
    res.json({ success: true });
});

app.get('/api/typing/:chatId', (req, res) => {
    const status = db.typingStatus[req.params.chatId];
    if (status && (getTimestamp() - status.timestamp < 3000) && status.email !== req.query.email) {
        res.json({ typing: db.users[status.email]?.name || 'Кто-то' });
    } else {
        res.json({ typing: null });
    }
});

// --- АДМИНКА ---
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== db.adminToken) return res.status(403).json({ error: 'Доступ запрещен' });
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== db.adminToken) return res.status(403).json({ error: 'Не Дуров' });
    if (db.users[targetEmail]) {
        db.users[targetEmail].stars = (db.users[targetEmail].stars || 0) + parseInt(amount);
        logAction('admin', `Начислено ${amount} звезд`, targetEmail);
        res.json({ success: true });
    } else {
        res.status(404).json({ error: 'Пользователь не найден' });
    }
});

// --- ГЛАВНЫЕ МАРШРУТЫ ---
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/admin.html', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));
app.get('/client.html', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

// --- ЗАПУСК ---
app.listen(PORT, () => {
    console.log(`[MolotGram Engine] Сервер запущен на порту ${PORT}`);
    console.log(`Время запуска: ${new Date().toLocaleString()}`);
});