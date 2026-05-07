const ErrorHandler = require("../utils/ErrorHandler");
const catchAsyncErrors = require("./catchAsyncErrors");
const jwt = require("../utils/simpleJwt");
const User = require("../model/user");
const Shop = require("../model/shop");

const getApprovalStatus = (seller) => seller?.approvalStatus || "approved";

exports.isAuthenticated = catchAsyncErrors(async(req,res,next) => {
    const {token} = req.cookies;

    if(!token){
        return next(new ErrorHandler("Please login to continue", 401));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);

    req.user = await User.findById(decoded.id);

    if(!req.user){
        return next(new ErrorHandler("User not found", 401));
    }

    next();
});


exports.isSeller = catchAsyncErrors(async (req, res, next) => {
    const token = req.cookies.seller_token;
    if (!token) return next(new ErrorHandler("Login required", 401));
  
    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);
    req.seller = await Shop.findById(decoded.id);

    if (!req.seller) {
        return next(new ErrorHandler("Seller not found", 401));
    }

    if (getApprovalStatus(req.seller) !== "approved") {
        return next(new ErrorHandler("Vendor access is pending admin approval", 403));
    }

    next();
  });


exports.isAdmin = (...roles) => {
    return (req, res, next) => {
        const role = String(req.user?.role || "").toLowerCase();
        const allowed = roles.map((r) => String(r).toLowerCase());
        if (!allowed.includes(role)) {
            return next(new ErrorHandler(`${req.user?.role} can not access this resources!`));
        }
        next();
    };
};
