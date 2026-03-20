const pool = require("../db");
const jwt = require("jsonwebtoken");

// ── Helpers ────────────────────────────────────────────────────────────────

function verifyGuardOrWarden(req, res) {
  const token = req.headers.authorization;
  if (!token) {
    res.status(401).json({ msg: "No token" });
    return null;
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== "guard" && decoded.role !== "warden") {
      res.status(403).json({ msg: "Access denied" });
      return null;
    }
    return decoded;
  } catch {
    res.status(401).json({ msg: "Invalid token" });
    return null;
  }
}

function broadcastToWardens(app, event, payload) {
  const io = app.get("io");
  const userSockets = app.get("userSockets");
  for (const [key, socketId] of userSockets.entries()) {
    if (key.startsWith("warden_")) {
      payload !== undefined
        ? io.to(socketId).emit(event, payload)
        : io.to(socketId).emit(event);
    }
  }
}

function startOtpTimer(app, secondsLeft) {
  const existing = app.get("otpTimer");
  if (existing) clearInterval(existing);

  const timer = setInterval(async () => {
    secondsLeft--;

    if (secondsLeft <= 0) {
      clearInterval(timer);
      app.set("otpTimer", null);

      broadcastToWardens(app, "otp-tick", { secondsLeft: 0, expired: true });

      try {
        // Collect sids of students still pending (not boarded) BEFORE updating
        const [pending] = await pool.query(
          `SELECT o.sid
           FROM outing o
           JOIN college_outing co ON co.oid = o.Oid
           WHERE o.OutingCategory = 'college'
             AND o.outingDate = CURDATE()
             AND UPPER(o.status) = 'APPROVED'
             AND co.boarding_status = 'pending'`,
        );

        // Step 1: mark college_outing rows as absent
        await pool.query(
          `UPDATE college_outing co
           JOIN outing o ON co.oid = o.Oid
           SET co.boarding_status = 'absent', co.return_status = 'N.A'
           WHERE o.OutingCategory = 'college'
             AND o.outingDate = CURDATE()
             AND UPPER(o.status) = 'APPROVED'
             AND co.boarding_status = 'pending'`,
        );

        // Step 2: mark the outing rows as unutilized
        await pool.query(
          `UPDATE outing o
           JOIN college_outing co ON o.Oid = co.oid
           SET o.status = 'unutilized'
           WHERE o.OutingCategory = 'college'
             AND o.outingDate = CURDATE()
             AND co.boarding_status = 'absent'
             AND UPPER(o.status) = 'APPROVED'`,
        );

        // Step 3: push otp-expired to each affected student
        const io = app.get("io");
        const userSockets = app.get("userSockets");
        for (const row of pending) {
          const socketId = userSockets.get(`student_${row.sid}`);
          if (socketId) io.to(socketId).emit("otp-expired");
        }

        console.log(
          `OTP expired: ${pending.length} student(s) marked unutilized`,
        );
      } catch (err) {
        console.error("OTP expiry cleanup error:", err);
      }
    } else {
      broadcastToWardens(app, "otp-tick", { secondsLeft, expired: false });
    }
  }, 1000);

  app.set("otpTimer", timer);
}

// ── Standard college outing endpoints ──────────────────────────────────────

exports.getTodaysApprovedCollegeOutings = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;
  try {
    const [rows] = await pool.query(`
  SELECT o.Oid, o.sid, s.Sname, s.profile_image,
         co.boarding_status, co.return_status,
         co.exit_time, co.entry_time
  FROM outing o
  JOIN student s ON o.sid = s.sid
  JOIN college_outing co ON o.Oid = co.oid
  WHERE o.OutingCategory = 'college'
    AND o.status = 'APPROVED'
    AND o.outingDate = CURDATE()
  ORDER BY s.Sname ASC
`);
    res.json(rows);
  } catch (err) {
    console.error("getTodaysApprovedCollegeOutings error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.markBoardingAttendance = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;
  const { oid } = req.body;
  try {
    await pool.query(
      `UPDATE college_outing SET boarding_status = 'boarded' WHERE oid = ?`,
      [oid],
    );
    res.json({ msg: "Student marked as boarded" });
  } catch (err) {
    console.error("markBoardingAttendance error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.completeBoardingSession = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;
  try {
    await pool.query(`
      UPDATE college_outing co
      JOIN outing o ON co.oid = o.Oid
      SET co.boarding_status = 'absent', co.return_status = 'N.A'
      WHERE o.OutingCategory = 'college'
        AND o.status = 'APPROVED'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'pending'
    `);
    await pool.query(`
      UPDATE outing o
      JOIN college_outing co ON o.Oid = co.oid
      SET o.status = 'unutilized'
      WHERE o.OutingCategory = 'college'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'absent'
        AND UPPER(o.status) = 'APPROVED'
    `);
    res.json({ msg: "Boarding session completed" });
  } catch (err) {
    console.error("completeBoardingSession error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.markReturnAttendance = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;
  const { oid } = req.body;
  try {
    const [rows] = await pool.query(
      `SELECT boarding_status FROM college_outing WHERE oid = ?`,
      [oid],
    );
    if (rows.length === 0 || rows[0].boarding_status !== "boarded") {
      return res.status(400).json({ msg: "Student did not board the bus" });
    }
    await pool.query(
      `UPDATE college_outing SET return_status = 'returned' WHERE oid = ?`,
      [oid],
    );
    res.json({ msg: "Student marked as returned" });
  } catch (err) {
    console.error("markReturnAttendance error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.completeReturnSession = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;
  try {
    await pool.query(`
      UPDATE college_outing co
      JOIN outing o ON co.oid = o.Oid
      SET co.return_status = 'absent'
      WHERE o.OutingCategory = 'college'
        AND o.status = 'APPROVED'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'boarded'
        AND co.return_status = 'pending'
    `);
    res.json({ msg: "Return session completed" });
  } catch (err) {
    console.error("completeReturnSession error:", err);
    res.status(500).json({ error: err.message });
  }
};

// ── OTP endpoints ──────────────────────────────────────────────────────────

exports.generateOTP = async (req, res) => {
  if (req.user.role !== "warden") {
    return res.status(403).json({ msg: "Only wardens can generate OTP" });
  }
  try {
    let departureTime = null;
    const [scheduleRows] = await pool.query(
      `SELECT departure_time, is_enabled FROM college_outing_schedule WHERE outing_date = CURDATE()`,
    );

    if (scheduleRows.length > 0 && scheduleRows[0].is_enabled) {
      departureTime = scheduleRows[0].departure_time;
    } else if (scheduleRows.length === 0) {
      const day = new Date().getDay();
      if (day === 0)
        return res
          .status(400)
          .json({ msg: "No college outing scheduled today" });
      departureTime = day === 6 ? "10:00:00" : "16:00:00";
    } else {
      return res
        .status(400)
        .json({ msg: "College outing is not scheduled for today" });
    }

    const [dh, dm] = departureTime.split(":").map(Number);
    const now = new Date();
    const dep = new Date();
    dep.setHours(dh, dm, 0, 0);

    const windowStart = new Date(dep.getTime() - 5 * 60 * 1000);
    const windowEnd = new Date(dep.getTime() + 30 * 60 * 1000);

    if (now < windowStart) {
      const mins = Math.ceil((windowStart - now) / 60000);
      return res.status(400).json({
        msg: `OTP can only be generated 5 minutes before departure. Try again in ${mins} minute(s).`,
      });
    }
    if (now > windowEnd) {
      return res.status(400).json({
        msg: "Departure window has closed. OTP generation is no longer available.",
      });
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    await pool.query(
      `DELETE FROM college_outing_otp WHERE outing_date = CURDATE()`,
    );
    await pool.query(
      `INSERT INTO college_outing_otp (otp, expires_at, outing_date)
       VALUES (?, DATE_ADD(NOW(), INTERVAL 5 MINUTE), CURDATE())`,
      [otp],
    );

    broadcastToWardens(req.app, "otp-generated", { otp, secondsLeft: 300 });
    startOtpTimer(req.app, 300);

    res.json({ msg: "OTP generated" });
  } catch (err) {
    console.error("generateOTP error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.getCurrentOTP = async (req, res) => {
  if (req.user.role !== "warden") {
    return res.status(403).json({ msg: "Only wardens can view OTP" });
  }
  try {
    const [otpRows] = await pool.query(
      `SELECT otp, expires_at FROM college_outing_otp
       WHERE outing_date = CURDATE() AND expires_at > NOW()
       LIMIT 1`,
    );
    if (otpRows.length === 0) return res.json({ otp: null });

    const [boardedRows] = await pool.query(
      `SELECT COUNT(*) AS cnt
       FROM college_outing co
       JOIN outing o ON co.oid = o.Oid
       WHERE o.OutingCategory = 'college'
         AND o.outingDate = CURDATE()
         AND co.boarding_status = 'boarded'`,
    );

    const secondsLeft = Math.max(
      0,
      Math.floor((new Date(otpRows[0].expires_at) - new Date()) / 1000),
    );

    res.json({
      otp: otpRows[0].otp,
      secondsLeft,
      can_cancel: boardedRows[0].cnt === 0,
    });
  } catch (err) {
    console.error("getCurrentOTP error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.cancelOTP = async (req, res) => {
  if (req.user.role !== "warden") {
    return res.status(403).json({ msg: "Only wardens can cancel OTP" });
  }
  try {
    const [boardedRows] = await pool.query(
      `SELECT COUNT(*) AS cnt
       FROM college_outing co
       JOIN outing o ON co.oid = o.Oid
       WHERE o.OutingCategory = 'college'
         AND o.outingDate = CURDATE()
         AND co.boarding_status = 'boarded'`,
    );
    if (boardedRows[0].cnt > 0) {
      return res.status(400).json({
        msg: "Cannot cancel — at least one student has already boarded using this OTP.",
      });
    }

    await pool.query(
      `DELETE FROM college_outing_otp WHERE outing_date = CURDATE()`,
    );

    const existing = req.app.get("otpTimer");
    if (existing) {
      clearInterval(existing);
      req.app.set("otpTimer", null);
    }

    broadcastToWardens(req.app, "otp-cancelled");
    res.json({ msg: "OTP cancelled successfully" });
  } catch (err) {
    console.error("cancelOTP error:", err);
    res.status(500).json({ error: err.message });
  }
};

exports.verifyStudentOTP = async (req, res) => {
  const sid = req.user.sid;
  const { otp } = req.body;
  try {
    const [otpRows] = await pool.query(
      `SELECT id FROM college_outing_otp
       WHERE outing_date = CURDATE() AND otp = ? AND expires_at > NOW()`,
      [otp],
    );
    if (otpRows.length === 0) {
      return res
        .status(400)
        .json({ msg: "Invalid or expired OTP. Please try again." });
    }

    const [outingRows] = await pool.query(
      `SELECT o.Oid, co.boarding_status
       FROM outing o
       JOIN college_outing co ON co.oid = o.Oid
       WHERE o.sid = ? AND o.OutingCategory = 'college'
         AND UPPER(o.status) = 'APPROVED' AND o.outingDate = CURDATE()
       LIMIT 1`,
      [sid],
    );
    if (outingRows.length === 0) {
      return res
        .status(404)
        .json({ msg: "No approved college outing found for today" });
    }
    if (outingRows[0].boarding_status === "boarded") {
      return res.status(400).json({ msg: "You are already marked as boarded" });
    }

    await pool.query(
      `UPDATE college_outing SET boarding_status = 'boarded', exit_time = NOW() WHERE oid = ?`,
      [outingRows[0].Oid],
    );

    const io = req.app.get("io");
    const userSockets = req.app.get("userSockets");

    const studentSocket = userSockets.get(`student_${sid}`);
    if (studentSocket) io.to(studentSocket).emit("college-boarded");

    broadcastToWardens(req.app, "otp-cancel-locked");

    res.json({ msg: "You have been marked as boarded!" });
  } catch (err) {
    console.error("verifyStudentOTP error:", err);
    res.status(500).json({ error: err.message });
  }
};
