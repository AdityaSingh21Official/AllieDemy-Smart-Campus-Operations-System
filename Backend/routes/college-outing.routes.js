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
router.post("/generate-otp", auth("warden"), controller.generateOTP);
router.post("/verify-otp", auth("student"), controller.verifyStudentOTP);

router.get("/current-otp", auth("warden"), controller.getCurrentOTP);
router.post("/generate-otp", auth("warden"), controller.generateOTP);
router.post("/cancel-otp", auth("warden"), controller.cancelOTP);
router.post("/verify-otp", auth("student"), controller.verifyStudentOTP);

module.exports = router;
