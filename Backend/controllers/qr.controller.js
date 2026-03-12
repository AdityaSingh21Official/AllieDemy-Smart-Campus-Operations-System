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
exports.verifyQR = async (req, res) => {
  const { token } = req.body;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { oid, direction } = decoded;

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

    // EXIT scan
    if (direction === "OUT") {
      if (rows[0].exit_time)
        return res.status(400).json({ msg: "Already exited" });

      await pool.query(`UPDATE self_outing SET exit_time=NOW() WHERE oid=?`, [
        oid,
      ]);
    }

    // ENTRY scan
    if (direction === "IN") {
      if (!rows[0].exit_time)
        return res.status(400).json({ msg: "Exit not recorded" });

      if (rows[0].entry_time)
        return res.status(400).json({ msg: "Already returned" });

      await pool.query(`UPDATE self_outing SET entry_time=NOW() WHERE oid=?`, [
        oid,
      ]);
    }

    res.json({
      msg: `Scan successful (${direction})`,
      student: rows[0],
      direction: direction, // ADD THIS LINE
    });
  } catch (err) {
    console.error("QR Verify Error:", err.message); // Log the actual error
    res.status(401).json({ msg: "QR expired or invalid: " + err.message });
  }
};
