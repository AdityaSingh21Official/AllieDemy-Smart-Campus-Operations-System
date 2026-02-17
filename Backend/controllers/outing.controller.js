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
    // basic validation
    if (!destination || !outingTime || !outingCategory) {
      return res.status(400).json({ msg: "Missing required fields" });
    }

    const category = outingCategory.toLowerCase();

    // AUTO-REJECT previous day's pending outings
    await pool.query(
      `UPDATE outing
   SET status = 'rejected'
   WHERE status = 'pending'
     AND outingDate < CURDATE()`,
    );

    // AUTO-EXPIRE previous day's unfinished outings (only for self category)
    if (category === "self") {
      await pool.query(
        `UPDATE self_outing so
     JOIN outing o ON so.oid = o.Oid
     SET so.entry_time = '23:59:59'
     WHERE o.sid = ?
       AND so.approval_status = 'approved'
       AND so.entry_time IS NULL
       AND o.outingDate < CURDATE()`,
        [sid],
      );
    }

    // RULE 1: check if student already has an active outing (for ALL categories)
    const [openRequests] = await pool.query(
      `SELECT o.Oid, o.status, o.OutingCategory
   FROM outing o
   WHERE o.sid = ?
     AND o.outingDate = CURDATE()
     AND o.status IN ('pending', 'approved')`,
      [sid],
    );

    if (openRequests.length > 0) {
      const currentRequest = openRequests[0];
      const isPending = currentRequest.status === "pending";

      return res.status(400).json({
        msg: isPending
          ? "Outing request pending. Please wait for warden approval."
          : "Outing is already active for today.",
      });
    }
    // TODO: Add validation for other categories when tables are ready

    // RULE 2: force outing date to TODAY (server-side)
    const [[{ today }]] = await pool.query("SELECT CURDATE() as today");
    const outingDate = today;

    // insert outing request
    // insert outing request with status set to 'pending'
    await pool.query(
      `INSERT INTO outing
   (destination, OutingTime, OutingCategory, outingDate, sid, status)
   VALUES (?, ?, ?, ?, ?, 'pending')`,
      [destination, outingTime.toLowerCase(), category, outingDate, sid],
    );

    res.json({ msg: "Outing request submitted successfully" });
  } catch (err) {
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
      `SELECT o.Oid, o.status, o.OutingCategory, so.entry_time
       FROM outing o
       LEFT JOIN self_outing so ON so.oid = o.Oid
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
    if (o.status.toLowerCase() === "approved") {
      // self: completed if entry_time exists
      if (category === "self" && o.entry_time) {
        return res.json({ status: "completed", oid: o.Oid, category });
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
    res.json({ msg: "Outing cancelled successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
