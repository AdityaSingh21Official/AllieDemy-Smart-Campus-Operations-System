const pool = require("../db");

/**
 * Get all pending outing requests
 */
exports.getPendingOutings = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        o.Oid,
        o.destination,
        o.OutingTime,
        o.OutingCategory,
        o.outingDate,
        s.sid,
        s.Sname,
        s.SoffEmail
      FROM outing o
      JOIN student s ON o.sid = s.sid
      WHERE o.status = 'PENDING'
    `);

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Approve or reject outing
 */
exports.decideOuting = async (req, res) => {
  const { oid, decision } = req.body;
  const wid = req.user.wid;

  try {
    if (!oid || !decision) {
      return res.status(400).json({ msg: "Missing data" });
    }

    const finalDecision = decision.toUpperCase();

    if (!["APPROVED", "REJECTED"].includes(finalDecision)) {
      return res.status(400).json({ msg: "Invalid decision" });
    }

    // Check outing category
    const [outings] = await pool.query(
      `SELECT OutingCategory FROM outing WHERE Oid = ?`,
      [oid],
    );

    if (outings.length === 0) {
      return res.status(404).json({ msg: "Outing not found" });
    }

    const category = outings[0].OutingCategory.toLowerCase();

    // Update main outing table
    await pool.query(`UPDATE outing SET status = ? WHERE Oid = ?`, [
      finalDecision,
      oid,
    ]);

    // Handle self outing table
    if (category === "self") {
      await pool.query(
        `INSERT INTO self_outing 
         (oid, transportType, return_time, approval_status, wid)
         VALUES (?, 'NA', '00:00:00', ?, ?)`,
        [oid, finalDecision.toLowerCase(), wid],
      );
    }

    // (Future) handle college outing here if needed
    // Handle college outing table
    if (category === "college") {
      await pool.query(`INSERT INTO college_outing (oid) VALUES (?)`, [oid]);
    }

    res.json({ msg: `Outing ${finalDecision}` });

    // Notify the student
    const io = req.app.get("io");
    const userSockets = req.app.get("userSockets");

    const [[{ sid }]] = await pool.query(
      "SELECT sid FROM outing WHERE Oid = ?",
      [oid],
    );
    const socketId = userSockets.get(`student_${sid}`);
    if (socketId) {
      io.to(socketId).emit("outing-update", {
        status: finalDecision.toLowerCase(),
      });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Get approved outings history (Self + College)
 */
exports.getApprovedOutingsHistory = async (req, res) => {
  try {
    const [rows] = await pool.query(`
  SELECT 
    o.Oid,
    o.destination,
    o.OutingTime,
    o.OutingCategory,
    o.outingDate,
    s.sid,
    s.Sname,
    s.SoffEmail,
    so.exit_time AS self_exit_time,
    so.entry_time AS self_entry_time,
    so.approval_status,
    so.status AS self_status,
    co.boarding_status,
    co.return_status,
    co.exit_time AS college_exit_time,
    co.entry_time AS college_entry_time
  FROM outing o
  JOIN student s ON o.sid = s.sid
  LEFT JOIN self_outing so ON o.Oid = so.oid
  LEFT JOIN college_outing co ON o.Oid = co.oid
  WHERE o.status = 'APPROVED'
  ORDER BY o.outingDate DESC, o.Oid DESC
`);

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

// Dashboard stats + recent activity
exports.getDashboardStats = async (req, res) => {
  try {
    const [[{ pending }]] = await pool.query(
      `SELECT COUNT(*) as pending FROM outing WHERE UPPER(status) = 'PENDING'`,
    );

    const [[{ currentlyOut }]] = await pool.query(
      `SELECT COUNT(*) as currentlyOut FROM self_outing 
       WHERE exit_time IS NOT NULL AND entry_time IS NULL`,
    );

    const recent = await pool.query(
      `SELECT s.Sname, o.OutingCategory, o.status, o.outingDate
       FROM outing o
       JOIN student s ON o.sid = s.sid
       WHERE UPPER(o.status) IN ('APPROVED','REJECTED')
       ORDER BY o.Oid DESC
       LIMIT 5`,
    );

    res.json({
      pending,
      currentlyOut,
      recentActivity: recent[0],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Get late students (students marked late at 10 PM or who returned late)
exports.getLateStudents = async (req, res) => {
  // Allow both warden and guard
  if (req.user.role !== "warden" && req.user.role !== "guard") {
    return res.status(403).json({ msg: "Access denied" });
  }

  try {
    // Get self outings marked as late
    const [selfLate] = await pool.query(`
      SELECT 
        s.sid,
        s.Sname,
        s.SoffEmail,
        'self' AS outing_type,
        so.exit_time,
        so.entry_time,
        so.status,
        o.outingDate
      FROM outing o
      JOIN student s ON o.sid = s.sid
      JOIN self_outing so ON o.Oid = so.oid
      WHERE o.OutingCategory = 'self'
        AND o.outingDate = CURDATE()
        AND so.status = 'late'
      ORDER BY s.Sname ASC
    `);

    // Get college outings marked as late
    const [collegeLate] = await pool.query(`
      SELECT 
        s.sid,
        s.Sname,
        s.SoffEmail,
        'college' AS outing_type,
        co.exit_time,
        co.entry_time,
        co.return_status AS status,
        o.outingDate
      FROM outing o
      JOIN student s ON o.sid = s.sid
      JOIN college_outing co ON o.Oid = co.oid
      WHERE o.OutingCategory = 'college'
        AND o.outingDate = CURDATE()
        AND co.return_status = 'late'
      ORDER BY s.Sname ASC
    `);

    res.json({
      self: selfLate,
      college: collegeLate,
      total: selfLate.length + collegeLate.length,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
