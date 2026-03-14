const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/schedule.controller");

// Get schedule for next 15 days
router.get("/", controller.getSchedule);

// Update schedule for a single day (warden only, requires password)
router.post("/update", auth("warden"), controller.updateSchedule);

// Delete a schedule entry
router.post("/delete", auth("warden"), controller.deleteSchedule);

// Check if college outing is available today
router.get("/check-today", controller.checkTodayAvailability);

module.exports = router;
