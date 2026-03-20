const pool = require("../db");

/**
 * Get schedule for TODAY + next 6 days (total 7 days, starting from today)
 */
exports.getSchedule = async (req, res) => {
  try {
    const schedules = [];

    // Get today's date from MySQL (no timezone issues)
    const [[{ today }]] = await pool.query(`SELECT CURDATE() as today`);

    for (let i = 0; i < 7; i++) {
      // Calculate date using MySQL date arithmetic
      const [[{ dateStr, dayOfWeek }]] = await pool.query(
        `SELECT 
          DATE_ADD(?, INTERVAL ? DAY) as dateStr,
          DAYOFWEEK(DATE_ADD(?, INTERVAL ? DAY)) - 1 as dayOfWeek`,
        [today, i, today, i],
      );
      // dayOfWeek: 0=Sunday, 1=Monday, ..., 6=Saturday

      // Check if there's an explicit schedule in DB
      const [rows] = await pool.query(
        `SELECT 
           DATE_FORMAT(outing_date, '%Y-%m-%d') as outing_date,
           is_enabled, 
           departure_time, 
           return_time
         FROM college_outing_schedule
         WHERE outing_date = ?
         LIMIT 1`,
        [dateStr],
      );

      if (rows.length > 0) {
        // Use explicit schedule from DB (date already formatted as string)
        schedules.push({
          outing_date: rows[0].outing_date,
          is_enabled: rows[0].is_enabled,
          departure_time: rows[0].departure_time,
          return_time: rows[0].return_time,
        });
      } else {
        // Apply default schedule based on day of week
        let defaultSchedule = {
          outing_date: dateStr,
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

        schedules.push(defaultSchedule);
      }
    }

    res.json(schedules);
  } catch (err) {
    console.error("getSchedule error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Update schedule for a single day (NO password needed)
 */
exports.updateSchedule = async (req, res) => {
  const { outing_date, is_enabled, departure_time, return_time } = req.body;

  try {
    // Extract just YYYY-MM-DD regardless of format
    let formattedDate = outing_date;
    if (typeof outing_date === "string") {
      // If it has time/timezone info, strip it
      formattedDate = outing_date.split("T")[0];
    }

    console.log("Received date:", outing_date, "→ Formatted:", formattedDate);

    // Validate date range (simple string comparison)
    const today = new Date();
    const todayStr = today.toISOString().split("T")[0];

    const maxDate = new Date(today);
    maxDate.setDate(maxDate.getDate() + 7);
    const maxDateStr = maxDate.toISOString().split("T")[0];

    if (formattedDate < todayStr || formattedDate > maxDateStr) {
      return res
        .status(400)
        .json({ msg: "Can only modify schedule for today up to next 6 days" });
    }

    // If outing is disabled, use dummy time values
    const finalDepartureTime = is_enabled ? departure_time : "00:00:00";
    const finalReturnTime = is_enabled ? return_time : "00:00:00";

    // VALIDATE: Departure time must be before return time (only when outing is enabled)
    if (is_enabled) {
      if (!departure_time || !return_time) {
        return res
          .status(400)
          .json({ msg: "Please provide both departure and return times" });
      }

      // Compare times as strings (HH:MM:SS format)
      if (departure_time >= return_time) {
        return res
          .status(400)
          .json({ msg: "Departure time must be before return time" });
      }
    }

    // Check if record exists
    const [existing] = await pool.query(
      `SELECT outing_date FROM college_outing_schedule WHERE outing_date = ?`,
      [formattedDate],
    );

    if (existing.length > 0) {
      // UPDATE existing record
      await pool.query(
        `UPDATE college_outing_schedule 
         SET is_enabled = ?, departure_time = ?, return_time = ?
         WHERE outing_date = ?`,
        [is_enabled, finalDepartureTime, finalReturnTime, formattedDate],
      );
      console.log("Updated schedule for:", formattedDate);
    } else {
      // INSERT new record
      await pool.query(
        `INSERT INTO college_outing_schedule (outing_date, is_enabled, departure_time, return_time)
         VALUES (?, ?, ?, ?)`,
        [formattedDate, is_enabled, finalDepartureTime, finalReturnTime],
      );
      console.log("Inserted schedule for:", formattedDate);
    }

    res.json({ msg: "Schedule updated successfully" });
  } catch (err) {
    console.error("updateSchedule error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Delete a schedule entry
 */
exports.deleteSchedule = async (req, res) => {
  const { date, password } = req.body;
  const wid = req.user.wid;

  try {
    // Verify warden password
    const [wardenRows] = await pool.query(
      `SELECT Wid FROM warden WHERE Wid = ? AND Wid = ?`,
      [wid, password],
    );

    if (wardenRows.length === 0) {
      return res.status(401).json({ msg: "Invalid password" });
    }

    await pool.query(
      `DELETE FROM college_outing_schedule WHERE outing_date = ?`,
      [date],
    );

    res.json({ msg: "Schedule deleted successfully" });
  } catch (err) {
    console.error("deleteSchedule error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Check if college outing is available for today
 */
exports.checkTodayAvailability = async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT is_enabled, departure_time, return_time
       FROM college_outing_schedule
       WHERE outing_date = CURDATE()`,
    );

    if (rows.length === 0 || !rows[0].is_enabled) {
      return res.json({
        available: false,
        msg: "College outing not scheduled for today",
      });
    }

    // Check if current time is before departure time
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:00`;
    const departureTime = rows[0].departure_time;

    if (currentTime >= departureTime) {
      return res.json({
        available: false,
        msg: "College outing departure time has passed",
        departure_time: rows[0].departure_time,
        return_time: rows[0].return_time,
      });
    }

    res.json({
      available: true,
      departure_time: rows[0].departure_time,
      return_time: rows[0].return_time,
      msg: "College outing available",
    });
  } catch (err) {
    console.error("checkTodayAvailability error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Get default schedule for a specific day of week
 */
exports.getDefaultSchedule = (dayOfWeek) => {
  // 0=Sunday, 1=Monday, ..., 6=Saturday
  if (dayOfWeek === 0) {
    return { is_enabled: false, departure_time: null, return_time: null };
  } else if (dayOfWeek === 6) {
    return {
      is_enabled: true,
      departure_time: "10:00:00",
      return_time: "20:00:00",
    };
  } else {
    return {
      is_enabled: true,
      departure_time: "16:00:00",
      return_time: "20:00:00",
    };
  }
};
