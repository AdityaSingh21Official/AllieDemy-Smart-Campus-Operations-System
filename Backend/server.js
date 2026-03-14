require("dotenv").config();
const pool = require("./db");
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());
app.use("/uploads", express.static("uploads"));
app.use(express.static("public"));

app.use("/api/auth", require("./routes/auth.routes"));
app.use("/api/student", require("./routes/student.routes"));
app.use("/api/warden", require("./routes/warden.routes"));
app.use("/api/outing", require("./routes/outing.routes"));
app.use("/api/qr", require("./routes/qr.routes"));
app.use("/api/college-outing", require("./routes/college-outing.routes"));
app.use("/api/schedule", require("./routes/schedule.routes"));

const cron = require("node-cron");

// Auto-reject expired pending outings every day at 11:59 PM
cron.schedule("59 23 * * *", async () => {
  try {
    await pool.query(
      `UPDATE outing
       SET status = 'rejected'
       WHERE status = 'pending'
         AND outingDate < CURDATE()`,
    );
    console.log("✅ Auto-rejected expired pending outings");
  } catch (err) {
    console.error("❌ Error auto-rejecting outings:", err);
  }
});

/* app.get("/", (req, res) => {
  res.send("Backend is running");
}); */

const http = require("http");
const https = require("https");
// const selfsigned = require("selfsigned");
const { Server } = require("socket.io");

// const server = http.createServer(app);
// const io = new Server(server, { cors: { origin: "*" } });

const fs = require("fs");
const server = https.createServer(
  {
    key: fs.readFileSync("192.168.137.1+1-key.pem"),
    cert: fs.readFileSync("192.168.137.1+1.pem"),
  },
  app,
);
const io = new Server(server, { cors: { origin: "*" } });

// Map to track userId → socketId
const userSockets = new Map();

io.on("connection", (socket) => {
  socket.on("register", ({ role, id }) => {
    const key = `${role}_${id}`;
    userSockets.set(key, socket.id);
  });

  socket.on("disconnect", () => {
    for (const [key, sid] of userSockets.entries()) {
      if (sid === socket.id) {
        userSockets.delete(key);
        break;
      }
    }
  });
});

// Export so controllers can use it
app.set("io", io);
app.set("userSockets", userSockets);

// server.listen(process.env.PORT, () => {
//   console.log(`Backend running on http://localhost:${process.env.PORT}`);
// });

/* server.listen(process.env.PORT, "0.0.0.0", () => {
  console.log(`Backend running on http://0.0.0.0:${process.env.PORT}`);
});
 */

const os = require("os");

function getHotspotIP() {
  const interfaces = os.networkInterfaces();

  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (
        net.family === "IPv4" &&
        !net.internal &&
        net.address.startsWith("192.168.137.")
      ) {
        return net.address;
      }
    }
  }

  // fallback (if hotspot not found)
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }

  return "Unable to detect IP";
}

server.listen(process.env.PORT, "0.0.0.0", () => {
  const ip = getHotspotIP();
  console.log(`\nBackend running at:\n`);
  console.log(`https://${ip}:${process.env.PORT}\n`);
});
