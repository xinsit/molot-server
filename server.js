const express = require('express');
const cors = require('cors');
const path = require('path');
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const users = {}; // Теперь ключ - это EMAIL
const messages = []; 
const ADMIN_TOKEN = "SuperSecretMolotKey123"; 

// Функция проверки почты
function isValidEmail(email) {
    // Проверка на базовый формат (текст@текст.текст)
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!re.test(email)) return false;
    
    // Проверка популярных доменов (по желанию можно расширить)
    const validDomains = ['gmail.com', 'mail.ru', 'yandex.ru', 'yahoo.com', 'outlook.com', 'bk.ru', 'inbox.ru', 'list.ru'];
    const domain = email.split('@')[1].toLowerCase();
    return validDomains.includes(domain);
}

// РЕГИСТРАЦИЯ
app.post('/api/register', (req, res) => {
    const { email, nickname, password } = req.body;
    
    if (!email || !nickname || !password) return res.status(400).json({ error: "Заполните все поля" });
    if (!isValidEmail(email)) return res.status(400).json({ error: "Неверный формат почты (нужен Gmail, Mail.ru и т.д.)" });
    if (users[email]) return res.status(400).json({ error: "Эта почта уже занята" });
    if (nickname.length < 2) return res.status(400).json({ error: "Ник слишком короткий" });

    users[email] = { nickname, password, stars: 500 }; 
    res.json({ success: true, message: "Аккаунт создан!" });
});

// ВХОД (по почте)
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;
    const user = users[email];
    
    if (!user || user.password !== password) {
        return res.status(401).json({ error: "Неверная почта или пароль" });
    }
    res.json({ success: true, email, nickname: user.nickname, stars: user.stars });
});

// ЧАТ: Получить сообщения
app.get('/api/chat', (req, res) => {
    res.json(messages);
});

// ЧАТ: Отправить сообщение
app.post('/api/chat', (req, res) => {
    const { email, text } = req.body;
    if (users[email] && text) {
        messages.push({ nickname: users[email].nickname, text, time: Date.now() });
    }
    res.json({ success: true });
});

// МАГАЗИН ПОДАРКОВ
app.post('/api/gift', (req, res) => {
    const { fromEmail, toEmail, gift } = req.body;
    
    if (!users[fromEmail]) return res.status(404).json({error: "Отправитель не найден"});
    if (!users[toEmail]) return res.status(404).json({error: "Получатель с такой почтой не найден"});
    if (fromEmail === toEmail) return res.status(400).json({error: "Нельзя дарить подарки самому себе"});
    
    const prices = { "Роза": 50, "Мишка": 100, "Самолет": 300, "Корона": 1000 };
    const price = prices[gift];

    if (users[fromEmail].stars < price) return res.status(400).json({error: "Недостаточно звезд!"});

    users[fromEmail].stars -= price;
    users[toEmail].stars += price; 
    
    // Добавляем системное сообщение в чат о подарке
    messages.push({ nickname: "Система", text: `🎁 Пользователь ${users[fromEmail].nickname} подарил ${gift} пользователю ${users[toEmail].nickname}!`, time: Date.now() });

    res.json({ success: true, message: `Вы подарили ${gift} пользователю ${users[toEmail].nickname}!` });
});

// АДМИНКА
app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetEmail, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: "Доступ запрещен" });
    if (users[targetEmail]) {
        users[targetEmail].stars += parseInt(amount);
        res.json({ success: true, message: `Начислено ${amount} звёзд для ${users[targetEmail].nickname}` });
    } else {
        res.status(404).json({ error: "Пользователь с такой почтой не найден" });
    }
});

app.get('/api/admin/users/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: "Отказано" });
    res.json(users);
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Сервер работает`));