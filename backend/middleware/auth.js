
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({
      message: "Authentication required"
    });
  }

  let payload;

  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({
      message: "Invalid or expired token"
    });
  }

  try {
    // A token lasts 2 hours, so check the account is still active on every request
    const account = mongoose.isValidObjectId(payload.sub)
      ? await User.findById(payload.sub).select("role isActive")
      : null;

    if (!account || account.isActive === false || account.role !== payload.role) {
      return res.status(401).json({
        message: "Account unavailable. Please sign in again."
      });
    }
  } catch (error) {
    console.error("Authentication error:", error.message);
    return res.status(500).json({
      message: "Server error. Try again later."
    });
  }

  req.user = payload;
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        message: "Authentication required"
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: "Access denied"
      });
    }

    next();
  };
}

module.exports = { requireAuth, requireRole };
