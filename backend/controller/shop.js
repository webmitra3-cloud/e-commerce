const express = require("express");
const router = express.Router();
const Shop = require("../model/shop");
const { isAuthenticated, isSeller, isAdmin } = require("../middleware/auth");
const cloudinary = require("cloudinary");
const catchAsyncErrors = require("../middleware/catchAsyncErrors");
const ErrorHandler = require("../utils/ErrorHandler");
const sendShopToken = require("../utils/shopToken");

const getApprovalStatus = (seller) => seller?.approvalStatus || "approved";

// create shop
router.post(
  "/create-shop",
  catchAsyncErrors(async (req, res, next) => {
    const { name, email, password, avatar, address, phoneNumber, zipCode } = req.body;
    const normalizedEmail = String(email || "").trim().toLowerCase();

    if (!name || !normalizedEmail || !password || !avatar || !address || !phoneNumber || !zipCode) {
      return next(new ErrorHandler("Please provide all required vendor details", 400));
    }

    const shopExists = await Shop.findOne({ email: normalizedEmail });
    if (shopExists) {
      return next(new ErrorHandler("User already exists", 400));
    }

    const result = await cloudinary.v2.uploader.upload(avatar, { folder: "avatars" });

    const createdShop = await Shop.create({
      name,
      email: normalizedEmail,
      password,
      address,
      phoneNumber,
      zipCode,
      approvalStatus: "pending",
      approvalRequestedAt: new Date(),
      avatar: { public_id: result.public_id, url: result.secure_url },
    });

    const safeSeller = createdShop.toObject();
    delete safeSeller.password;

    res.status(201).json({
      success: true,
      seller: safeSeller,
      message: "Vendor request submitted. An admin must approve it before access is granted.",
    });
  })
);

// login shop
router.post(
  "/login-shop",
  catchAsyncErrors(async (req, res, next) => {
    try {
      const { email, password } = req.body;
      const normalizedEmail = String(email || "").trim().toLowerCase();

      if (!email || !password) {
        return next(new ErrorHandler("Please provide the all fields", 400));
      }

      const user = await Shop.findOne({ email: normalizedEmail }).select("+password");
      if (!user) {
        return next(new ErrorHandler("User doesn't exists!", 400));
      }

      const approvalStatus = getApprovalStatus(user);
      if (approvalStatus === "pending") {
        return next(new ErrorHandler("Vendor access is pending admin approval", 403));
      }

      if (approvalStatus === "rejected") {
        const note = user.approvalNote ? ` Reason: ${user.approvalNote}` : "";
        return next(new ErrorHandler(`Vendor request was rejected.${note}`, 403));
      }

      const isPasswordValid = await user.comparePassword(password);
      if (!isPasswordValid) {
        return next(new ErrorHandler("Please provide the correct information", 400));
      }

      sendShopToken(user, 201, res);
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// load shop
router.get(
  "/getseller",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    const seller = await Shop.findById(req.seller._id);
    if (!seller) {
      return next(new ErrorHandler("Seller not found", 404));
    }

    res.status(200).json({ success: true, seller });
  })
);

// logout from shop
router.get("/logout", (req, res) => {
  const isProduction = process.env.NODE_ENV === "PRODUCTION";
  res.clearCookie("seller_token", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });
  res.status(200).json({ success: true, message: "Logout successful" });
});

// get shop info
router.get(
  "/get-shop-info/:id",
  catchAsyncErrors(async (req, res, next) => {
    try {
      const shop = await Shop.findById(req.params.id);
      res.status(201).json({
        success: true,
        shop,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// update shop profile picture
router.put(
  "/update-shop-avatar",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    try {
      const existsSeller = await Shop.findById(req.seller._id);

      const imageId = existsSeller.avatar.public_id;

      await cloudinary.v2.uploader.destroy(imageId);

      const myCloud = await cloudinary.v2.uploader.upload(req.body.avatar, {
        folder: "avatars",
        width: 150,
      });

      existsSeller.avatar = {
        public_id: myCloud.public_id,
        url: myCloud.secure_url,
      };

      await existsSeller.save();

      res.status(200).json({
        success: true,
        seller: existsSeller,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// update seller info
router.put(
  "/update-seller-info",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    try {
      const { name, description, address, phoneNumber, zipCode } = req.body;

      const shop = await Shop.findById(req.seller._id);

      if (!shop) {
        return next(new ErrorHandler("User not found", 400));
      }

      shop.name = name;
      shop.description = description;
      shop.address = address;
      shop.phoneNumber = phoneNumber;
      shop.zipCode = zipCode;

      await shop.save();

      res.status(201).json({
        success: true,
        shop,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// all sellers --- for admin
router.get(
  "/admin-all-sellers",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const sellers = await Shop.find().sort({
        createdAt: -1,
      });
      res.status(201).json({
        success: true,
        sellers,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// update seller approval status --- admin
router.put(
  "/admin-update-seller-approval/:id",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const { approvalStatus, approvalNote } = req.body;

      if (!["approved", "rejected"].includes(approvalStatus)) {
        return next(new ErrorHandler("Invalid approval status", 400));
      }

      const seller = await Shop.findById(req.params.id);

      if (!seller) {
        return next(new ErrorHandler("Seller is not available with this id", 400));
      }

      seller.approvalStatus = approvalStatus;
      seller.approvalNote = String(approvalNote || "").trim();
      seller.approvedBy = approvalStatus === "approved" ? req.user._id : null;
      seller.approvedAt = approvalStatus === "approved" ? new Date() : null;

      await seller.save();

      res.status(200).json({
        success: true,
        seller,
        message:
          approvalStatus === "approved"
            ? "Vendor approved successfully"
            : "Vendor request rejected",
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// delete seller --- admin
router.delete(
  "/delete-seller/:id",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const seller = await Shop.findById(req.params.id);

      if (!seller) {
        return next(new ErrorHandler("Seller is not available with this id", 400));
      }

      await Shop.findByIdAndDelete(req.params.id);

      res.status(201).json({
        success: true,
        message: "Seller deleted successfully!",
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// update seller withdraw methods --- sellers
router.put(
  "/update-payment-methods",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    try {
      const { withdrawMethod } = req.body;

      const seller = await Shop.findByIdAndUpdate(
        req.seller._id,
        {
          withdrawMethod,
        },
        { new: true }
      );

      res.status(201).json({
        success: true,
        seller,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// delete seller withdraw methods --- only seller
router.delete(
  "/delete-withdraw-method/",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    try {
      const seller = await Shop.findById(req.seller._id);

      if (!seller) {
        return next(new ErrorHandler("Seller not found with this id", 400));
      }

      seller.withdrawMethod = null;

      await seller.save();

      res.status(201).json({
        success: true,
        seller,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

module.exports = router;
