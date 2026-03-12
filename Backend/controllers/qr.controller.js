const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const pool = require("../db");

/**
 * Generate QR after approval (student side - self category only)
 */
exports.generateQR = async (req, res) => {
  const sid = req.user.sid;
  const { oid, direction } = req.body; // direction: OUT or IN

  try {
    // check approved self outing
    const [rows] = await pool.query(
      `SELECT so.approval_status
       FROM self_outing so
       JOIN outing o ON so.oid = o.Oid
       WHERE o.Oid=? AND o.sid=? AND o.OutingCategory='self'`,
      [oid, sid],
    );

    if (rows.length === 0 || rows[0].approval_status !== "approved") {
      return res.status(403).json({ msg: "Outing not approved" });
    }

    // create short-lived token (5 min)
    const token = jwt.sign({ oid, sid, direction }, process.env.JWT_SECRET, {
      expiresIn: "5m",
    });

    const qr = await QRCode.toDataURL(token);

    res.json({ qr });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Guard scans QR
 */
/**
 * Guard scans QR - VALIDATE ONLY, don't update DB yet
 */
exports.verifyQR = async (req, res) => {
  const { token } = req.body;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { oid, sid, direction } = decoded;

    const [rows] = await pool.query(
      `SELECT 
        s.sid, s.Sname, s.profile_image,
        so.exit_time, so.entry_time
       FROM student s
       JOIN outing o ON s.sid = o.sid
       JOIN self_outing so ON so.oid = o.Oid
       WHERE o.Oid=?`,
      [oid],
    );

    if (rows.length === 0)
      return res.status(404).json({ msg: "Invalid outing" });

    // Check validity but DON'T update yet
    if (direction === "OUT") {
      if (rows[0].exit_time)
        return res.status(400).json({ msg: "Already exited" });
    }

    if (direction === "IN") {
      if (!rows[0].exit_time)
        return res.status(400).json({ msg: "Exit not recorded yet" });
      if (rows[0].entry_time)
        return res.status(400).json({ msg: "Already returned" });
    }

    // Return student info + token for confirmation
    res.json({
      msg: `Valid QR (${direction})`,
      student: rows[0],
      direction: direction,
      token: token, // Send back for confirmation
    });
  } catch (err) {
    console.error("QR Verify Error:", err.message);
    res.status(401).json({ msg: "QR expired or invalid" });
  }
};

/**
 * Guard confirms scan - NOW update the database
 */
exports.confirmScan = async (req, res) => {
  const { token } = req.body;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { oid, direction } = decoded;

    const [rows] = await pool.query(
      `SELECT so.exit_time, so.entry_time, o.sid
       FROM self_outing so
       JOIN outing o ON o.Oid = so.oid
       WHERE so.oid = ?`,
      [oid],
    );

    if (rows.length === 0)
      return res.status(404).json({ msg: "Invalid outing" });

    const sid = rows[0].sid;

    // Update database
    if (direction === "OUT") {
      if (rows[0].exit_time)
        return res.status(400).json({ msg: "Already exited" });

      await pool.query(`UPDATE self_outing SET exit_time=NOW() WHERE oid=?`, [
        oid,
      ]);

      // Notify student via socket that they've been marked as EXITED
      const io = req.app.get("io");
      const userSockets = req.app.get("userSockets");
      const socketId = userSockets.get(`student_${sid}`);

      if (socketId) {
        io.to(socketId).emit("exit-confirmed");
      }
    }

    if (direction === "IN") {
      if (!rows[0].exit_time)
        return res.status(400).json({ msg: "Exit not recorded" });
      if (rows[0].entry_time)
        return res.status(400).json({ msg: "Already returned" });

      await pool.query(`UPDATE self_outing SET entry_time=NOW() WHERE oid=?`, [
        oid,
      ]);

      // Notify student via socket that they've been marked as ENTERED
      const io = req.app.get("io");
      const userSockets = req.app.get("userSockets");
      const socketId = userSockets.get(`student_${sid}`);

      if (socketId) {
        io.to(socketId).emit("entry-confirmed");
      }
    }

    res.json({
      msg: `${direction === "OUT" ? "Exit" : "Entry"} confirmed successfully`,
      direction: direction,
    });
  } catch (err) {
    console.error("Confirm Error:", err.message);
    res.status(401).json({ msg: "Confirmation failed" });
  }
};
