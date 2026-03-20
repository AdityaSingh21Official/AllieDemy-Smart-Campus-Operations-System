const pool = require("../db");

/**
 * Student requests an outing
 * Rules enforced:
 * 1. Only ONE active outing allowed
 * 2. Outing date is ALWAYS today's date (server-controlled)
 */
exports.requestOuting = async (req, res) => {
  const { destination, outingTime, outingCategory } = req.body;
  const sid = req.user.sid;

  try {
    if (!destination || !outingTime || !outingCategory) {
      return res.status(400).json({ msg: "Missing required fields" });
    }

    const category = outingCategory.toLowerCase();

    // Validate college outing against schedule
    if (category === "college") {
      const [scheduleRows] = await pool.query(
        `SELECT is_enabled, departure_time, return_time
     FROM college_outing_schedule
     WHERE outing_date = CURDATE()`,
      );

      if (scheduleRows.length === 0 || !scheduleRows[0].is_enabled) {
        return res
          .status(400)
          .json({ msg: "College outing is not scheduled for today" });
      }

      // Check if current time is before departure time
      const now = new Date();
      const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:00`;
      const departureTime = scheduleRows[0].departure_time;

      if (currentTime >= departureTime) {
        return res.status(400).json({
          msg: "College outing departure time has passed. Cannot apply now.",
        });
      }
    }
    // Cleanup queries — wrapped so they never block the main flow
    try {
      await pool.query(
        `UPDATE outing SET status = 'rejected'
         WHERE UPPER(status) = 'PENDING' AND outingDate < CURDATE()`,
      );
    } catch (e) {
      console.error("auto-reject failed:", e.message);
    }

    if (category === "self") {
      try {
        await pool.query(
          `UPDATE self_outing so
           JOIN outing o ON so.oid = o.Oid
           SET so.entry_time = CONCAT(DATE(NOW()), ' 23:59:59')
           WHERE o.sid = ?
             AND so.approval_status = 'approved'
             AND so.entry_time IS NULL
             AND o.outingDate < CURDATE()`,
          [sid],
        );
      } catch (e) {
        console.error("auto-expire failed:", e.message);
      }
    }

    // Check for existing active outing today — case insensitive
    const [openRequests] = await pool.query(
      `SELECT Oid, status FROM outing
       WHERE sid = ?
         AND outingDate = CURDATE()
         AND UPPER(status) IN ('PENDING', 'APPROVED')`,
      [sid],
    );

    if (openRequests.length > 0) {
      const isPending = openRequests[0].status.toUpperCase() === "PENDING";
      return res.status(400).json({
        msg: isPending
          ? "Outing request pending. Please wait for warden approval."
          : "Outing is already active for today.",
      });
    }

    // Insert using CURDATE() directly — no JS date involved
    await pool.query(
      `INSERT INTO outing (destination, OutingTime, OutingCategory, outingDate, sid, status)
       VALUES (?, ?, ?, CURDATE(), ?, 'pending')`,
      [destination, outingTime.toLowerCase(), category, sid],
    );

    // Notify wardens via socket
    const io = req.app.get("io");
    const userSockets = req.app.get("userSockets");
    if (io && userSockets) {
      for (const [key, socketId] of userSockets.entries()) {
        if (key.startsWith("warden_")) {
          io.to(socketId).emit("new-outing-request");
        }
      }
    }

    res.json({ msg: "Outing request submitted successfully" });
  } catch (err) {
    console.error("requestOuting error:", err.message);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Fetch latest approved outing for logged-in student (self category only)
 */
exports.getMyApprovedOuting = async (req, res) => {
  const sid = req.user.sid;

  try {
    const [rows] = await pool.query(
      `SELECT o.Oid
       FROM outing o
       JOIN self_outing so ON so.oid = o.Oid
       WHERE o.sid = ?
         AND o.OutingCategory = 'self'
         AND so.approval_status = 'approved'
       ORDER BY o.Oid DESC
       LIMIT 1`,
      [sid],
    );

    if (rows.length === 0) {
      return res.status(404).json({ msg: "No approved outing found" });
    }

    res.json({ oid: rows[0].Oid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Get current outing status for logged-in student (self category only)
 * Returns: { status: "none" | "pending" | "approved" | "rejected", oid?: number }
 */
exports.getMyStatus = async (req, res) => {
  const sid = req.user.sid;
  try {
    const [rows] = await pool.query(
      `SELECT o.Oid, o.status, o.OutingCategory, so.entry_time, 
              co.boarding_status, co.return_status
       FROM outing o
       LEFT JOIN self_outing so ON so.oid = o.Oid
       LEFT JOIN college_outing co ON co.oid = o.Oid
       WHERE o.sid = ?
         AND o.outingDate = CURDATE()
       ORDER BY o.Oid DESC
       LIMIT 1`,
      [sid],
    );
    if (rows.length === 0) return res.json({ status: "none" });

    const o = rows[0];
    const category = o.OutingCategory.toLowerCase();

    if (o.status.toLowerCase() === "pending") {
      return res.json({ status: "pending", oid: o.Oid, category });
    }
    if (o.status.toLowerCase() === "rejected") {
      return res.json({ status: "rejected", oid: o.Oid, category });
    }
    if (o.status.toLowerCase() === "unutilized") {
      return res.json({ status: "none" }); // Unutilized = allow new request
    }
    if (o.status.toLowerCase() === "approved") {
      // SELF: completed if entry_time exists
      if (category === "self" && o.entry_time) {
        return res.json({ status: "completed", oid: o.Oid, category });
      }
      // COLLEGE: completed if return_status is 'returned', 'late', or 'absent'
      if (category === "college") {
        // Check if they have actually returned (entry_time exists)
        // We need to query college_outing table to get entry_time
        const [coRows] = await pool.query(
          `SELECT entry_time FROM college_outing WHERE oid = ?`,
          [o.Oid],
        );

        // If entry_time exists, they've completed the outing
        if (coRows.length > 0 && coRows[0].entry_time) {
          return res.json({ status: "completed", oid: o.Oid, category });
        }

        // Still active - include boarding_status AND return_status
        return res.json({
          status: "approved",
          oid: o.Oid,
          category,
          boarding_status: o.boarding_status || "pending",
          return_status: o.return_status || "pending",
        });
      }
      return res.json({ status: "approved", oid: o.Oid, category });
    }

    return res.json({ status: "none" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

exports.cancelOuting = async (req, res) => {
  const sid = req.user.sid;
  const { oid } = req.body;
  try {
    const [rows] = await pool.query(
      `SELECT Oid FROM outing WHERE Oid = ? AND sid = ? AND status = 'pending'`,
      [oid, sid],
    );
    if (!rows.length) {
      return res
        .status(400)
        .json({ msg: "Cannot cancel: outing not found or not pending" });
    }
    await pool.query(`DELETE FROM outing WHERE Oid = ?`, [oid]);

    const io = req.app.get("io");
    const userSockets = req.app.get("userSockets");

    for (const [key, socketId] of userSockets.entries()) {
      if (key.startsWith("warden_")) {
        io.to(socketId).emit("new-outing-request"); // reuse same event, triggers loadOutings()
      }
    }

    res.json({ msg: "Outing cancelled successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
