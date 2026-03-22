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
app.use("/api/management", require("./routes/management.routes"));
app.use("/api/event", require("./routes/event.routes"));
app.use("/api/complaint", require("./routes/complaint.routes"));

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

// Auto-insert default college outing schedule at midnight
// Auto-insert default college outing schedule at midnight
cron.schedule("1 0 * * *", async () => {
  await ensureTodaySchedule();
});

// Auto-mark students as late/absent if not returned by 10 PM
cron.schedule("0 22 * * *", async () => {
  try {
    // SELF OUTINGS: Mark status as 'late' if exited but not returned by 10 PM
    const [selfLate] = await pool.query(
      `UPDATE self_outing so
       JOIN outing o ON so.oid = o.Oid
       SET so.status = 'late'
       WHERE o.OutingCategory = 'self'
         AND o.outingDate = CURDATE()
         AND so.exit_time IS NOT NULL
         AND so.entry_time IS NULL
         AND so.status = 'exited'`,
    );

    // COLLEGE OUTINGS: Mark as 'late' if boarded but not returned by 10 PM
    const [collegeLate] = await pool.query(
      `UPDATE college_outing co
       JOIN outing o ON co.oid = o.Oid
       SET co.return_status = 'late'
       WHERE o.OutingCategory = 'college'
         AND o.outingDate = CURDATE()
         AND co.boarding_status = 'boarded'
         AND co.return_status = 'pending'`,
    );

    const totalLate =
      (selfLate.affectedRows || 0) + (collegeLate.affectedRows || 0);
    console.log(`✅ Marked ${totalLate} students as late at 10 PM`);

    // Broadcast to all wardens and guards
    const io = app.get("io");
    const userSockets = app.get("userSockets");

    if (totalLate > 0 && io && userSockets) {
      for (const [key, socketId] of userSockets.entries()) {
        if (key.startsWith("warden_") || key.startsWith("guard_")) {
          io.to(socketId).emit("late-students-alert", { count: totalLate });
        }
      }
    }
  } catch (err) {
    console.error("❌ Error marking late students:", err);
  }
});

// Function to ensure today's schedule exists (runs on startup and at midnight)
async function ensureTodaySchedule() {
  try {
    // Get today's date from MySQL to avoid timezone issues
    const [[{ today: dateStr, dayOfWeek }]] = await pool.query(
      `SELECT CURDATE() as today, DAYOFWEEK(CURDATE()) - 1 as dayOfWeek`,
    );
    // dayOfWeek: 0=Sunday, 1=Monday, ..., 6=Saturday

    // Check if schedule already exists for today
    const [existing] = await pool.query(
      `SELECT outing_date FROM college_outing_schedule WHERE outing_date = ?`,
      [dateStr],
    );

    if (existing.length === 0) {
      // No entry exists, insert default schedule
      let defaultSchedule = {
        is_enabled: true,
        departure_time: "16:00:00", // 4:00 PM
        return_time: "20:00:00", // 8:00 PM
      };

      if (dayOfWeek === 0) {
        // Sunday - OFF
        defaultSchedule.is_enabled = false;
        defaultSchedule.departure_time = "00:00:00";
        defaultSchedule.return_time = "00:00:00";
      } else if (dayOfWeek === 6) {
        // Saturday - 10 AM to 8 PM
        defaultSchedule.departure_time = "10:00:00";
        defaultSchedule.return_time = "20:00:00";
      }

      await pool.query(
        `INSERT INTO college_outing_schedule (outing_date, is_enabled, departure_time, return_time)
         VALUES (?, ?, ?, ?)`,
        [
          dateStr,
          defaultSchedule.is_enabled,
          defaultSchedule.departure_time,
          defaultSchedule.return_time,
        ],
      );

      console.log(
        `✅ Auto-inserted default schedule for ${dateStr} (${dayOfWeek === 0 ? "Sunday" : dayOfWeek === 6 ? "Saturday" : "Weekday"})`,
      );
    } else {
      console.log(
        `ℹ️ Schedule already exists for ${dateStr}, no insert needed`,
      );
    }
  } catch (err) {
    console.error("❌ Error ensuring today's schedule:", err);
  }
}

const http = require("http");
const https = require("https");
const { Server } = require("socket.io");

const fs = require("fs");
const server = https.createServer(
  {
    key: fs.readFileSync("192.168.137.1+1-key.pem"),
    cert: fs.readFileSync("192.168.137.1+1.pem"),
  },
  app,
);
const io = new Server(server, { cors: { origin: "*" } });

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

app.set("io", io);
app.set("userSockets", userSockets);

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

  ensureTodaySchedule();
});
