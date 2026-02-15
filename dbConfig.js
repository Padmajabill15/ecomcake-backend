require('dotenv').config();
const mysql = require('mysql2');

const createConnection = () => {
  if (process.env.DATABASE_URL) {
    console.log("🔌 Connecting using DATABASE_URL...");
    return mysql.createConnection(process.env.DATABASE_URL);
  } else {
    console.log("🔌 Connecting using manual DB config...");
    return mysql.createConnection({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT, 
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });
  }
};

const db = createConnection();

db.connect((err) => {
  if (err) {
    console.error("❌ Database connection failed:", err.message);
  } else {
    console.log("✅ Database connected successfully");
  }
});

module.exports = db;
