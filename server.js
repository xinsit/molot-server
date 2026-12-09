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
const ADMIN_TOKEN = "SuperSecretMolotKey123";

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));

// ==========================================
// БАЗА ДАННЫХ (IN-MEMORY)
// ==========================================
const db = {
    users: {},       // email -> user object
    chats: {},       // chatId -> chat object
    messages: {},    // chatId -> array of messages
    logs: [],        // Логи для админки
    onlineUsers: {}  // email -> socket.id
};

// ==========================================
// УТИЛИТЫ
// ==========================================
const getTimestamp = () => Date.now();

const sanitizeHTML = (str) => {
    if (!str) return '';
    return str.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
};

const logAction = (type, message, email = 'System') => {
    const logEntry = { id: uuidv4(), type, message, email, timestamp: getTimestamp() };
    db.logs.push(logEntry);
    if (db.logs.length > 1000) db.logs.shift();
    console.log(`[LOG] [${type.toUpperCase()}] ${email}: ${message}`);
};

const findUser = (email) => db.users[email];
const findUserByUsername = (un) => Object.values(db.users).find(u => u.username === un.replace('@', '').toLowerCase());

// ==========================================
// СИГНАЛЬНЫЙ СЕРВЕР (Socket.io) + ОНЛАЙН СТАТУС
// ==========================================
io.on("connection", (socket) => {
    console.log(`[SOCKET] Connect: ${socket.id}`);

    socket.on("user_connected", (email) => {
        if (db.users[email]) {
            db.onlineUsers[email] = socket.id;
            db.users[email].isOnline = true;
            db.users[email].lastSeen = getTimestamp();
            io.emit("update_online_status", { email, isOnline: true });
            console.log(`[ONLINE] ${email} is now online`);
        }
    });

    socket.on("call_user", (data) => {
        const targetSocket = db.onlineUsers[data.userToCall];
        if (targetSocket) {
            io.to(targetSocket).emit("incoming_call", { 
                signal: data.signalData, 
                from: data.from, 
                name: data.name,
                avatar: data.avatar
            });
        }
    });

    socket.on("answer_call", (data) => {
        const targetSocket = db.onlineUsers[data.to];
        if (targetSocket) {
            io.to(targetSocket).emit("call_accepted", data.signal);
        }
    });

    socket.on("end_call", (data) => {
        const targetSocket = db.onlineUsers[data.to];
        if (targetSocket) {
            io.to(targetSocket).emit("call_ended");
        }
    });

    socket.on("disconnect", () => {
        let disconnectedEmail = null;
        for (const [email, sid] of Object.entries(db.onlineUsers)) {
            if (sid === socket.id) {
                disconnectedEmail = email;
                delete db.onlineUsers[email];
                break;
            }
        }
        if (disconnectedEmail && db.users[disconnectedEmail]) {
            db.users[disconnectedEmail].isOnline = false;
            db.users[disconnectedEmail].lastSeen = getTimestamp();
            io.emit("update_online_status", { email: disconnectedEmail, isOnline: false, lastSeen: getTimestamp() });
            console.log(`[OFFLINE] ${disconnectedEmail} disconnected`);
        }
    });
});
// ==========================================
// API: АВТОРИЗАЦИЯ
// ==========================================
app.get('/api/auth/check-username/:username', (req, res) => {
    const clean = req.params.username.replace('@', '').toLowerCase();
    if (clean.length < 5) return res.json({ available: false, error: 'Минимум 5 символов' });
    const isTaken = findUserByUsername(clean);
    res.json({ available: !isTaken });
});

app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;
        if (!email || !password || !name || !username) return res.status(400).json({ error: 'Заполните все поля' });
        if (findUser(email)) return res.status(400).json({ error: 'Почта занята' });

        const cleanUn = username.replace('@', '').toLowerCase();
        if (cleanUn.length < 5) return res.status(400).json({ error: 'Юзернейм от 5 символов' });
        if (findUserByUsername(cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });

        db.users[email] = {
            email, password, name: sanitizeHTML(name), username: cleanUn,
            bio: 'Я в MolotGram!', avatar: null, stars: 100, 
            theme: 'dark', isOnline: false, lastSeen: getTimestamp(), createdAt: getTimestamp()
        };

        // Создаем "Избранное" для каждого юзера
        const savedId = `saved_${email}`;
        db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [email] };
        db.messages[savedId] = [];

        logAction('register', `Регистрация @${cleanUn}`, email);
        res.status(201).json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        const user = findUser(email);
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверная почта или пароль' });
        
        logAction('login', `Вход в систему`, email);
        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ==========================================
// API: ПРОФИЛЬ И ПОИСК
// ==========================================
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, bio, avatar, theme } = req.body;
        const user = findUser(email);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (name) user.name = sanitizeHTML(name);
        if (bio !== undefined) user.bio = sanitizeHTML(bio);
        if (avatar !== undefined) user.avatar = avatar; // Base64
        if (theme) user.theme = theme;

        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка профиля' });
    }
});

app.get('/api/users/search', (req, res) => {
    try {
        const q = req.query.q?.replace('@', '').toLowerCase();
        if (!q) return res.json([]);
        const results = Object.values(db.users)
            .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
            .slice(0, 20)
            .map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar, isOnline: u.isOnline }));
        res.json(results);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка поиска' });
    }
});

// ==========================================
// API: ЧАТЫ
// ==========================================
app.get('/api/chats/:email', (req, res) => {
    try {
        const email = req.params.email;
        const myChats = Object.values(db.chats).filter(c => c.members.includes(email));
        
        const formatted = myChats.map(c => {
            const msgs = db.messages[c.id] || [];
            const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
            
            let chatData = { ...c, lastMessage: lastMsg };

            if (c.type === 'private') {
                const partnerEmail = c.members.find(m => m !== email);
                const partner = findUser(partnerEmail);
                if (partner) {
                    chatData.name = partner.name;
                    chatData.avatar = partner.avatar;
                    chatData.isOnline = partner.isOnline;
                    chatData.lastSeen = partner.lastSeen;
                    chatData.username = partner.username;
                } else {
                    chatData.name = 'Удален';
                }
            }
            return chatData;
        });

        formatted.sort((a, b) => {
            const tA = a.lastMessage ? a.lastMessage.timestamp : 0;
            const tB = b.lastMessage ? b.lastMessage.timestamp : 0;
            return tB - tA;
        });

        res.json(formatted);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки чатов' });
    }
});

app.post('/api/chats/create-private', (req, res) => {
    try {
        const { creatorEmail, targetEmail } = req.body;
        if (!findUser(creatorEmail) || !findUser(targetEmail)) return res.status(404).json({ error: 'Юзер не найден' });

        const chatId = [creatorEmail, targetEmail].sort().join('_');
        
        if (!db.chats[chatId]) {
            db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail] };
            db.messages[chatId] = [];
            logAction('chat', `Создан чат`, creatorEmail);
        }
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/chats/create-group', (req, res) => {
    try {
        const { creatorEmail, type, name } = req.body;
        if (!findUser(creatorEmail) || !name) return res.status(400).json({ error: 'Ошибка данных' });

        const chatId = `chat_${uuidv4()}`;
        db.chats[chatId] = { 
            id: chatId, type: type || 'group', name: sanitizeHTML(name), 
            members: [creatorEmail], admins: [creatorEmail] 
        };
        db.messages[chatId] = [];
        
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});
// ==========================================
// API: СООБЩЕНИЯ И РЕАКЦИИ
// ==========================================

// Получить сообщения
app.get('/api/messages/:chatId', (req, res) => {
    try {
        const chatId = req.params.chatId;
        const requester = req.query.email;
        
        if (!db.chats[chatId]) return res.status(404).json({ error: 'Чат не найден' });

        const msgs = db.messages[chatId] || [];
        
        // Отмечаем прочитанными
        if (requester) {
            msgs.forEach(m => {
                if (m.senderEmail !== requester) m.isRead = true;
            });
        }

        res.json({ chat: db.chats[chatId], messages: msgs });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки' });
    }
});

// Отправить сообщение
app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text, type, media, replyTo } = req.body;
        const chat = db.chats[chatId];
        const user = findUser(senderEmail);

        if (!chat || !user) return res.status(404).json({ error: 'Ошибка данных' });
        
        // Запрет на запись в каналы для обычных юзеров
        if (chat.type === 'channel' && !chat.admins.includes(senderEmail)) {
            return res.status(403).json({ error: 'В канале могут писать только админы' });
        }

        const newMessage = {
            id: uuidv4(),
            senderEmail: senderEmail,
            senderName: user.name,
            senderAvatar: user.avatar,
            text: text ? sanitizeHTML(text) : null,
            type: type || 'text', // text, image, voice
            media: media || null,
            replyTo: replyTo || null,
            reactions: {}, // { "👍": ["email1", "email2"] }
            timestamp: getTimestamp(),
            isRead: false,
            isEdited: false
        };

        if (!db.messages[chatId]) db.messages[chatId] = [];
        db.messages[chatId].push(newMessage);

        // Ограничение истории (последние 2000 сообщений)
        if (db.messages[chatId].length > 2000) {
            db.messages[chatId].shift();
        }

        logAction('message', `Новое сообщение в ${chatId}`, senderEmail);
        res.status(201).json({ success: true, message: newMessage });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка отправки' });
    }
});

// Удалить сообщение
app.post('/api/messages/delete', (req, res) => {
    try {
        const { chatId, messageId, email } = req.body;
        const msgs = db.messages[chatId];
        if (!msgs) return res.status(404).json({ error: 'Нет сообщений' });

        const msgIndex = msgs.findIndex(m => m.id === messageId);
        if (msgIndex === -1) return res.status(404).json({ error: 'Сообщение не найдено' });

        const msg = msgs[msgIndex];
        const chat = db.chats[chatId];
        
        // Удалять могут только авторы или админы чата
        if (msg.senderEmail !== email && !chat.admins?.includes(email)) {
            return res.status(403).json({ error: 'Нет прав' });
        }

        msgs.splice(msgIndex, 1);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка удаления' });
    }
});

// Поставить реакцию
app.post('/api/messages/react', (req, res) => {
    try {
        const { chatId, messageId, email, emoji } = req.body;
        const msgs = db.messages[chatId];
        if (!msgs) return res.status(404).json({ error: 'Нет чата' });

        const msg = msgs.find(m => m.id === messageId);
        if (!msg) return res.status(404).json({ error: 'Нет сообщения' });

        if (!msg.reactions) msg.reactions = {};
        if (!msg.reactions[emoji]) msg.reactions[emoji] = [];

        const userIndex = msg.reactions[emoji].indexOf(email);
        if (userIndex === -1) {
            msg.reactions[emoji].push(email); // Добавить реакцию
        } else {
            msg.reactions[emoji].splice(userIndex, 1); // Убрать реакцию
            if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
        }

        res.json({ success: true, reactions: msg.reactions });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка реакции' });
    }
});

// ==========================================
// API: АДМИНКА
// ==========================================
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Доступ запрещен' });
    res.json(db.logs);
});

app.get('/api/admin/users/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Доступ запрещен' });
    const safeUsers = Object.values(db.users).map(u => ({
        email: u.email, name: u.name, username: u.username, stars: u.stars, isOnline: u.isOnline
    }));
    res.json(safeUsers);
});

app.post('/api/admin/give-stars', (req, res) => {
    try {
        const { adminToken, targetEmail, amount } = req.body;
        if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: 'Вы не Дуров' });

        const user = findUser(targetEmail);
        if (!user) return res.status(404).json({ error: 'Юзер не найден' });

        user.stars = (user.stars || 0) + parseInt(amount);
        logAction('admin', `Начислено ${amount} звезд`, targetEmail);
        
        res.json({ success: true, newBalance: user.stars });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// ==========================================
// РАЗДАЧА СТАТИКИ И ЗАПУСК
// ==========================================
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

server.listen(PORT, () => {
    console.log(`===========================================`);
    console.log(`[MOLOTGRAM] Server started on port ${PORT}`);
    console.log(`[MOLOTGRAM] Admin Panel: http://localhost:${PORT}/admin`);
    console.log(`[MOLOTGRAM] Client App: http://localhost:${PORT}/client`);
    console.log(`===========================================`);
});
// ПОИСК И ЧАТЫ
app.get('/api/users/search', (req, res) => {
    const q = req.query.q?.replace('@', '').toLowerCase();
    if (!q) return res.json([]);
    const results = Object.values(db.users)
        .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
        .slice(0, 20)
        .map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar, isOnline: u.isOnline }));
    res.json(results);
});

app.get('/api/chats/:email', (req, res) => {
    const email = req.params.email;
    const myChats = Object.values(db.chats).filter(c => c.members.includes(email));
    
    const formatted = myChats.map(c => {
        const msgs = db.messages[c.id] || [];
        const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
        let data = { ...c, lastMessage: lastMsg };
        
        if (c.type === 'private') {
            const partner = findUser(c.members.find(m => m !== email));
            if (partner) {
                data.name = partner.name;
                data.avatar = partner.avatar;
                data.isOnline = partner.isOnline;
                data.username = partner.username;
            } else {
                data.name = 'Удален';
            }
        }
        return data;
    });

    formatted.sort((a, b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0));
    res.json(formatted);
});

app.post('/api/chats/create-private', (req, res) => {
    const { creatorEmail, targetEmail } = req.body;
    if (!findUser(creatorEmail) || !findUser(targetEmail)) return res.status(404).json({ error: 'Юзер не найден' });
    
    const chatId = [creatorEmail, targetEmail].sort().join('_');
    if (!db.chats[chatId]) {
        db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail] };
        db.messages[chatId] = [];
    }
    res.json({ success: true, chatId });
});

// СООБЩЕНИЯ
app.get('/api/messages/:chatId', (req, res) => {
    const chat = db.chats[req.params.chatId];
    if (!chat) return res.status(404).json({ error: 'Чат не найден' });
    
    const msgs = db.messages[req.params.chatId] || [];
    if (req.query.email) {
        msgs.forEach(m => { if (m.senderEmail !== req.query.email) m.isRead = true; });
    }
    res.json({ chat, messages: msgs });
});

app.post('/api/messages/send', (req, res) => {
    const { chatId, senderEmail, text } = req.body;
    const chat = db.chats[chatId];
    const user = findUser(senderEmail);
    if (!chat || !user) return res.status(404).json({ error: 'Ошибка данных' });

    const newMessage = {
        id: uuidv4(), senderEmail, senderName: user.name,
        senderAvatar: user.avatar, text: sanitizeHTML(text),
        type: 'text', timestamp: getTimestamp(), isRead: false
    };

    if (!db.messages[chatId]) db.messages[chatId] = [];
    db.messages[chatId].push(newMessage);
    if (db.messages[chatId].length > 2000) db.messages[chatId].shift();

    res.status(201).json({ success: true, message: newMessage });
});

// АДМИНКА
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: 'Доступ запрещен' });
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: 'Вы не Дуров' });
    
    const user = findUser(targetEmail);
    if (!user) return res.status(404).json({ error: 'Юзер не найден' });

    user.stars = (user.stars || 0) + parseInt(amount);
    res.json({ success: true, newBalance: user.stars });
});

// ОТДАЧА ФАЙЛОВ
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

server.listen(PORT, () => console.log(`[MolotGram] Server started on ${PORT}`));