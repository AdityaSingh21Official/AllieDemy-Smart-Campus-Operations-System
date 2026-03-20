const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/warden.controller");

router.get("/outings", auth("warden"), controller.getPendingOutings);
router.post("/decision", auth("warden"), controller.decideOuting);

router.get(
  "/approved-history",
  auth("warden"),
  controller.getApprovedOutingsHistory,
);

router.get("/dashboard-stats", auth("warden"), controller.getDashboardStats);
router.get("/late-students", auth(), controller.getLateStudents);

module.exports = router;
