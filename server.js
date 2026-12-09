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