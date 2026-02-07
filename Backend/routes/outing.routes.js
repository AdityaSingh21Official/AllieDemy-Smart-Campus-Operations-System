const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/outing.controller");

router.post("/request", auth("student"), controller.requestOuting);
router.get("/my-approved", auth("student"), controller.getMyApprovedOuting);

module.exports = router;
