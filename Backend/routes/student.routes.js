const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const upload = require("../middleware/upload");
const controller = require("../controllers/student.controller");

router.post(
  "/upload-profile",
  auth,
  upload.single("profilePic"),
  controller.uploadProfilePic,
);
router.get("/profile", auth("student"), controller.getProfile);
router.get("/outing-history", auth("student"), controller.getMyOutingHistory);

module.exports = router;
