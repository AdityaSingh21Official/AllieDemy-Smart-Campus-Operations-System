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

    // AUTO-EXPIRE previous day's unfinished outings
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

    // RULE 1: check if student already has an active outing
    // BLOCK if student already has a pending or active outing
    const [openRequests] = await pool.query(
      `SELECT o.Oid
   FROM outing o
   LEFT JOIN self_outing so ON so.oid = o.Oid
   WHERE o.sid = ?
     AND (
       so.approval_status = 'pending'
       OR (
         so.approval_status = 'approved'
         AND so.entry_time IS NULL
       )
     )`,
      [sid],
    );

    if (openRequests.length > 0) {
      return res.status(400).json({
        msg: "You already have an active or pending outing request",
      });
    }

    // RULE 2: force outing date to TODAY (server-side)
    const outingDate = new Date().toISOString().slice(0, 10);

    // insert outing request
    await pool.query(
      `INSERT INTO outing
       (destination, OutingTime, OutingCategory, outingDate, sid)
       VALUES (?, ?, ?, ?, ?)`,
      [
        destination,
        outingTime.toLowerCase(),
        outingCategory.toLowerCase(),
        outingDate,
        sid,
      ],
    );

    res.json({ msg: "Outing request submitted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Fetch latest approved outing for logged-in student
 */
exports.getMyApprovedOuting = async (req, res) => {
  const sid = req.user.sid;

  try {
    const [rows] = await pool.query(
      `SELECT o.Oid
       FROM outing o
       JOIN self_outing so ON so.oid = o.Oid
       WHERE o.sid = ?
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
 * Get current outing status for logged-in student
 * Returns: { status: "none" | "pending" | "approved" | "rejected", oid?: number }
 */
exports.getMyStatus = async (req, res) => {
  const sid = req.user.sid;

  try {
    // Get the most recent outing for this student
    const [rows] = await pool.query(
      `SELECT o.Oid, so.approval_status, so.exit_time, so.entry_time
       FROM outing o
       LEFT JOIN self_outing so ON so.oid = o.Oid
       WHERE o.sid = ?
       ORDER BY o.Oid DESC
       LIMIT 1`,
      [sid],
    );

    // No outing request exists
    if (rows.length === 0) {
      return res.json({ status: "none" });
    }

    const outing = rows[0];

    // If not yet inserted into self_outing (pending warden review)
    if (!outing.approval_status) {
      return res.json({ status: "pending", oid: outing.Oid });
    }

    // If rejected
    if (outing.approval_status === "rejected") {
      return res.json({ status: "rejected", oid: outing.Oid });
    }

    // If approved and still active (not yet returned)
    if (outing.approval_status === "approved" && !outing.entry_time) {
      return res.json({ status: "approved", oid: outing.Oid });
    }

    // If approved but already completed (returned)
    if (outing.approval_status === "approved" && outing.entry_time) {
      return res.json({ status: "completed", oid: outing.Oid });
    }

    // Default case
    return res.json({ status: "none" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
