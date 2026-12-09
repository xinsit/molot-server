const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware для обработки JSON и CORS
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

// Инициализация базы данных (в памяти)
const db = {
    users: {},       // email -> user object
    chats: {},       // chatId -> chat object
    typingStatus: {},// chatId -> { email, timestamp }
    logs: [],        // Системные логи для админки
    adminToken: "SuperSecretMolotKey123" // Мастер-ключ для входа в админку
};

// --- ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ---
const generateId = () => Math.random().toString(36).substr(2, 9);
const getTimestamp = () => Date.now();
const sanitizeInput = (str) => {
    if (!str) return '';
    // Базовая защита от XSS
    return str.replace(/</g, "&lt;").replace(/>/g, "&gt;");
};

function logAction(type, message, email = 'System') {
    const logEntry = {
        id: generateId(),
        type,
        message,
        email,
        timestamp: getTimestamp()
    };
    db.logs.push(logEntry);
    if (db.logs.length > 500) db.logs.shift(); // Ограничиваем лог до 500 записей
}

// --- АВТОРИЗАЦИЯ И РЕГИСТРАЦИЯ ---
app.get('/api/auth/check-username/:username', (req, res) => {
    const cleanUsername = req.params.username.replace('@', '').toLowerCase();
    
    if (cleanUsername.length < 5) {
        return res.json({ available: false, error: 'Минимум 5 символов' });
    }
    
    const isTaken = Object.values(db.users).find(u => u.username === cleanUsername);
    res.json({ available: !isTaken });
});

app.post('/api/auth/register', (req, res) => {
    try {
        let { email, password, name, username } = req.body;
        
        if (!email || !password || !name || !username) {
            return res.status(400).json({ error: 'Все поля обязательны' });
        }
        
        if (db.users[email]) {
            return res.status(400).json({ error: 'Почта уже зарегистрирована' });
        }
        
        const cleanUsername = username.replace('@', '').toLowerCase();
        
        if (cleanUsername.length < 5) {
            return res.status(400).json({ error: 'Юзернейм должен быть не менее 5 символов' });
        }
        
        if (Object.values(db.users).find(u => u.username === cleanUsername)) {
            return res.status(400).json({ error: 'Этот юзернейм уже занят' });
        }

        // Создаем пользователя
        db.users[email] = {
            email,
            password,
            name: sanitizeInput(name),
            username: cleanUsername,
            bio: 'Пользователь MolotGram',
            avatar: null,
            lastSeen: getTimestamp(),
            stars: 0,
            settings: {
                theme: 'dark',
                privacyLastSeen: 'everyone',
                privacyAvatar: 'everyone',
                notifications: true
            },
            createdAt: getTimestamp()
        };

        // Автоматически создаем чат "Избранное" (Saved Messages)
        const savedChatId = `saved_${email}`;
        db.chats[savedChatId] = {
            id: savedChatId,
            type: 'saved',
            name: 'Избранное',
            members: [email],
            messages: [],
            pinned: null
        };

        logAction('register', `Новый пользователь: ${name} (@${cleanUsername})`, email);
        res.status(201).json({ success: true });
    } catch (error) {
        logAction('error', `Ошибка регистрации: ${error.message}`, req.body.email);
        res.status(500).json({ error: 'Внутренняя ошибка сервера' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        
        if (!email || !password) {
            return res.status(400).json({ error: 'Введите почту и пароль' });
        }
        
        const user = db.users[email];
        
        if (!user || user.password !== password) {
            return res.status(401).json({ error: 'Неверный логин или пароль' });
        }
        
        user.lastSeen = getTimestamp();
        logAction('login', `Успешный вход в аккаунт`, email);
        
        res.json({ success: true, user });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// --- ПРОФИЛЬ И НАСТРОЙКИ ---
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, username, bio, avatar, settings } = req.body;
        const user = db.users[email];
        
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (username && username !== user.username) {
            const cleanUsername = username.replace('@', '').toLowerCase();
            
            if (cleanUsername.length < 5) {
                return res.status(400).json({ error: 'Юзернейм слишком короткий' });
            }
            if (Object.values(db.users).find(u => u.username === cleanUsername)) {
                return res.status(400).json({ error: 'Юзернейм уже занят' });
            }
            
            logAction('profile', `Смена юзернейма с @${user.username} на @${cleanUsername}`, email);
            user.username = cleanUsername;
        }

        if (name) user.name = sanitizeInput(name);
        if (bio !== undefined) user.bio = sanitizeInput(bio);
        if (avatar !== undefined) user.avatar = avatar;
        if (settings) user.settings = { ...user.settings, ...settings };

        logAction('profile', `Обновление профиля`, email);
        res.json({ success: true, user });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка обновления' });
    }
});

// --- ГЛОБАЛЬНЫЙ ПОИСК ---
app.get('/api/users/search', (req, res) => {
    try {
        const q = req.query.q?.replace('@', '').toLowerCase();
        if (!q || q.length < 2) return res.json([]);
        
        const results = Object.values(db.users)
            .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
            .slice(0, 20)
            .map(u => ({
                email: u.email,
                name: u.name,
                username: u.username,
                avatar: u.avatar,
                lastSeen: u.lastSeen
            }));
            
        res.json(results);
    } catch (error) {
        res.status(500).json({ error: 'Ошибка поиска' });
    }
});

// --- ЧАТЫ ---
app.get('/api/chats/:email', (req, res) => {
    try {
        const { email } = req.params;
        
        const myChats = Object.values(db.chats).filter(c => c.members.includes(email));
        
        const formattedChats = myChats.map(c => {
            const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
            
            let unreadCount = 0;
            c.messages.forEach(m => {
                if (m.senderEmail !== email && !m.isRead) unreadCount++;
            });
            
            if (c.type === 'private') {
                const partnerEmail = c.members.find(m => m !== email);
                const partner = db.users[partnerEmail];
                
                return {
                    ...c,
                    name: partner ? partner.name : 'Удаленный аккаунт',
                    avatar: partner ? partner.avatar : null,
                    partnerLastSeen: partner ? partner.lastSeen : null,
                    lastMessage: lastMsg,
                    unread: unreadCount
                };
            }
            
            return {
                ...c,
                lastMessage: lastMsg,
                unread: unreadCount
            };
        });
        
        // Сортировка по времени последнего сообщения
        formattedChats.sort((a, b) => {
            const timeA = a.lastMessage ? a.lastMessage.timestamp : 0;
            const timeB = b.lastMessage ? b.lastMessage.timestamp : 0;
            return timeB - timeA;
        });
        
        res.json(formattedChats);
    } catch (error) {
        res.status(500).json({ error: 'Ошибка загрузки чатов' });
    }
});

app.post('/api/chats/create-private', (req, res) => {
    try {
        const { creatorEmail, targetEmail } = req.body;
        
        if (!db.users[creatorEmail] || !db.users[targetEmail]) {
            return res.status(404).json({ error: 'Пользователь не найден' });
        }
        
        const chatId = [creatorEmail, targetEmail].sort().join('_');
        
        if (!db.chats[chatId]) {
            db.chats[chatId] = {
                id: chatId,
                type: 'private',
                members: [creatorEmail, targetEmail],
                messages: [],
                pinned: null,
                createdAt: getTimestamp()
            };
            logAction('chat', `Создан личный чат`, creatorEmail);
        }
        
        res.json({ success: true, chatId });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка создания чата' });
    }
});

app.post('/api/chats/create-group', (req, res) => {
    try {
        const { creatorEmail, groupName } = req.body;
        
        if (!groupName || groupName.trim() === '') {
            return res.status(400).json({ error: 'Введите название группы' });
        }
        
        const chatId = `group_${generateId()}`;
        
        db.chats[chatId] = {
            id: chatId,
            type: 'group',
            name: sanitizeInput(groupName),
            avatar: null,
            members: [creatorEmail],
            admins: [creatorEmail],
            messages: [],
            pinned: null,
            createdAt: getTimestamp()
        };
        
        logAction('chat', `Создана группа "${groupName}"`, creatorEmail);
        res.json({ success: true, chatId });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- СООБЩЕНИЯ ---
app.get('/api/messages/:chatId', (req, res) => {
    try {
        const { chatId } = req.params;
        const { email } = req.query;
        
        const chat = db.chats[chatId];
        if (!chat) return res.status(404).json({ error: 'Чат не найден' });
        
        // Помечаем сообщения как прочитанные
        if (email) {
            chat.messages.forEach(msg => {
                if (msg.senderEmail !== email) {
                    msg.isRead = true;
                }
            });
        }
        
        res.json(chat);
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text, type, media, replyToId, forwardedFrom } = req.body;
        
        const chat = db.chats[chatId];
        const user = db.users[senderEmail];
        
        if (!chat || !user) {
            return res.status(404).json({ error: 'Чат или пользователь не найден' });
        }
        
        // Проверка прав (для каналов)
        if (chat.type === 'channel' && !chat.admins.includes(senderEmail)) {
            return res.status(403).json({ error: 'В канале могут писать только админы' });
        }

        const newMessage = {
            id: generateId(),
            senderEmail,
            senderName: user.name,
            senderAvatar: user.avatar,
            text: text ? sanitizeInput(text) : null,
            type: type || 'text',
            media: media || null,
            replyToId: replyToId || null,
            forwardedFrom: forwardedFrom || null,
            reactions: {},
            comments: [],
            isRead: false,
            timestamp: getTimestamp(),
            isEdited: false
        };
        
        chat.messages.push(newMessage);
        
        // Ограничиваем историю до 1000 сообщений на чат, чтобы не упала память
        if (chat.messages.length > 1000) {
            chat.messages.shift();
        }
        
        if (type === 'image') {
            logAction('message', `Отправил картинку`, senderEmail);
        } else if (type === 'voice') {
            logAction('message', `Отправил голосовое`, senderEmail);
        } else {
            logAction('message', `Сообщение: ${text.substring(0, 30)}...`, senderEmail);
        }
        
        res.status(201).json({ success: true, message: newMessage });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка отправки' });
    }
});

app.post('/api/messages/react', (req, res) => {
    try {
        const { chatId, messageId, email, emoji } = req.body;
        const chat = db.chats[chatId];
        
        if (!chat) return res.status(404).json({ error: 'Нет чата' });
        
        const message = chat.messages.find(m => m.id === messageId);
        if (!message) return res.status(404).json({ error: 'Нет сообщения' });
        
        if (!message.reactions[emoji]) {
            message.reactions[emoji] = [];
        }
        
        const userIndex = message.reactions[emoji].indexOf(email);
        if (userIndex === -1) {
            message.reactions[emoji].push(email);
        } else {
            message.reactions[emoji].splice(userIndex, 1);
            if (message.reactions[emoji].length === 0) delete message.reactions[emoji];
        }
        
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/messages/delete', (req, res) => {
    try {
        const { chatId, messageId, email } = req.body;
        const chat = db.chats[chatId];
        
        if (!chat) return res.status(404).json({ error: 'Нет чата' });
        
        const messageIndex = chat.messages.findIndex(m => m.id === messageId);
        if (messageIndex === -1) return res.status(404).json({ error: 'Нет сообщения' });
        
        const message = chat.messages[messageIndex];
        
        if (message.senderEmail !== email && !chat.admins?.includes(email)) {
            return res.status(403).json({ error: 'Нет прав на удаление' });
        }
        
        chat.messages.splice(messageIndex, 1);
        logAction('message', `Удалил сообщение`, email);
        
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- СТАТУС "ПЕЧАТАЕТ" ---
app.post('/api/typing', (req, res) => {
    try {
        const { chatId, email } = req.body;
        db.typingStatus[chatId] = { email, timestamp: getTimestamp() };
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.get('/api/typing/:chatId', (req, res) => {
    try {
        const { chatId } = req.params;
        const { email } = req.query;
        const status = db.typingStatus[chatId];
        
        // Если статус обновлялся менее 3 секунд назад и это не мы
        if (status && (getTimestamp() - status.timestamp < 3000) && status.email !== email) {
            res.json({ typing: db.users[status.email]?.name || 'Кто-то' });
        } else {
            res.json({ typing: null });
        }
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- АДМИНКА ---
app.get('/api/admin/logs/:token', (req, res) => {
    try {
        if (req.params.token !== db.adminToken) {
            return res.status(403).json({ error: 'Доступ запрещен' });
        }
        res.json(db.logs);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/admin/give-stars', (req, res) => {
    try {
        const { adminToken, targetEmail, amount } = req.body;
        
        if (adminToken !== db.adminToken) {
            return res.status(403).json({ error: 'Вы не Дуров' });
        }
        
        if (db.users[targetEmail]) {
            db.users[targetEmail].stars = (db.users[targetEmail].stars || 0) + parseInt(amount);
            logAction('admin', `Начислено ${amount} звезд`, targetEmail);
            res.json({ success: true });
        } else {
            res.status(404).json({ error: 'Пользователь не найден' });
        }
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// --- РАЗДАЧА СТАТИКИ ---
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

// --- ЗАПУСК СЕРВЕРА ---
app.listen(PORT, () => {
    console.log(`[MolotGram Engine] Сервер успешно запущен на порту ${PORT}`);
    console.log(`[MolotGram Engine] Время запуска: ${new Date().toLocaleString()}`);
});