const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/college-outing.controller");

// Guard routes - allow both guard and warden to access
router.get("/today-approved", controller.getTodaysApprovedCollegeOutings);
router.post("/mark-boarding", controller.markBoardingAttendance);
router.post("/complete-boarding", controller.completeBoardingSession);
router.post("/mark-return", controller.markReturnAttendance);
router.post("/complete-return", controller.completeReturnSession);

module.exports = router;
