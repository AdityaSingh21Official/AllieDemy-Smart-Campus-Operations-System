const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/outing.controller");

router.post("/request", auth("student"), controller.requestOuting);
router.get("/my-approved", auth("student"), controller.getMyApprovedOuting);
router.get("/my-status", auth("student"), controller.getMyStatus);
router.post("/cancel", auth("student"), controller.cancelOuting);

module.exports = router;
