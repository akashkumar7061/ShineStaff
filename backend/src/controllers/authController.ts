import { jwtSecret } from '../config/secrets';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import RefreshToken from '../models/RefreshToken';
import { sendMail } from '../config/mailer';
import { AuthRequest } from '../middleware/auth';
import { uploadToCloudinary } from '../config/cloudinary';
import { MIN_PASSWORD_LENGTH, normalizePhone, phoneVariants, staffPhoneToSave } from '../utils/phone';

// Helper to parse cookies manually from headers
const parseCookies = (req: Request) => {
  const list: { [key: string]: string } = {};
  const rc = req.headers.cookie;
  if (rc) {
    rc.split(';').forEach((cookie) => {
      const parts = cookie.split('=');
      list[parts.shift()!.trim()] = decodeURI(parts.join('='));
    });
  }
  return list;
};

// Helper to generate and save both access and refresh tokens
const generateTokens = async (userId: string, res: Response) => {
  const secret = jwtSecret();
  
  // Access Token expires in 15 minutes
  const accessToken = jwt.sign({ id: userId }, secret, { expiresIn: '15m' });
  
  // Refresh Token expires in 30 days
  const refreshTokenString = jwt.sign({ id: userId }, secret, { expiresIn: '30d' });

  // Save the refresh token in the database
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 30);
  
  const newRefreshToken = new RefreshToken({
    token: refreshTokenString,
    userId,
    expiresAt
  });
  await newRefreshToken.save();

  // Set the refresh token as an HttpOnly, Secure, SameSite=Lax cookie for first-party support
  res.cookie('refreshToken', refreshTokenString, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000 // 30 days
  });

  // Set a non-HttpOnly cookie to notify the client that a refresh token exists
  res.cookie('hasRefreshToken', 'true', {
    secure: true,
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000 // 30 days
  });

  return { accessToken, refreshToken: refreshTokenString };
};

/** Admin only (see authRoutes): creates an account without logging into it. */
export const register = async (req: Request, res: Response) => {
  const { name, email, password, role, company, address, aadhaarNumber } = req.body;
  const phone = normalizePhone(req.body.phone);
  if (!phone) return res.status(400).json({ message: 'Enter a valid 10-digit mobile number' });
  if (typeof email !== 'string' || !email.trim()) return res.status(400).json({ message: 'Email is required' });
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }

  try {
    const existing = await User.findOne({ email: email.trim() });
    if (existing) {
      return res.status(400).json({ message: 'Email already in use' });
    }

    const existingPhone = await User.findOne({ phone: { $in: phoneVariants(phone) } });
    if (existingPhone) {
      return res.status(400).json({ message: 'Phone number already registered' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = new User({
      name,
      email: email.trim(),
      password: hashedPassword,
      role: role === 'admin' ? 'admin' : 'worker',
      company: company || 'SofaShine',
      phone,
      address: address || '',
      aadhaarNumber: aadhaarNumber || '',
      status: 'active',
      joiningDate: new Date()
    });

    await user.save();

    res.status(201).json({
      message: 'Account registered successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        company: user.company,
        phone: user.phone
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const login = async (req: Request, res: Response) => {
  const { phone, password } = req.body;
  if (typeof phone !== 'string' || typeof password !== 'string') {
    return res.status(401).json({ message: 'Invalid mobile number or password' });
  }

  try {
    const ten = normalizePhone(phone);
    const user = await User.findOne({
      phone: { $in: [phone, `+91${phone}`, phone.replace(/^\+91/, ''), ...(ten ? phoneVariants(ten) : [])] }
    });
    if (!user) {
      return res.status(401).json({ message: 'Invalid mobile number or password' });
    }

    if (user.status === 'inactive') {
      return res.status(403).json({ message: 'Your account is deactivated' });
    }

    const isMatch = await bcrypt.compare(password, user.password || '');
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid mobile number or password' });
    }

    const { accessToken, refreshToken } = await generateTokens(user._id.toString(), res);

    res.status(200).json({
      token: accessToken,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        company: user.company,
        photo: user.photo,
        phone: user.phone
      }
    });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const refresh = async (req: Request, res: Response) => {
  const cookies = parseCookies(req);
  const token = cookies.refreshToken || req.body?.refreshToken;

  if (!token) {
    return res.status(401).json({ message: 'Refresh token not found' });
  }

  try {
    const secret = jwtSecret();
    const decoded = jwt.verify(token, secret) as { id: string };

    const savedToken = await RefreshToken.findOne({ token, userId: decoded.id });
    if (!savedToken) {
      return res.status(401).json({ message: 'Refresh token invalid or revoked' });
    }

    if (savedToken.expiresAt < new Date()) {
      await RefreshToken.deleteOne({ _id: savedToken._id });
      return res.status(401).json({ message: 'Refresh token expired' });
    }

    const user = await User.findById(decoded.id);
    if (!user || user.status === 'inactive') {
      return res.status(401).json({ message: 'User not found or deactivated' });
    }

    const newAccessToken = jwt.sign({ id: user._id }, secret, { expiresIn: '15m' });
    res.status(200).json({ token: newAccessToken });
  } catch (error: any) {
    return res.status(401).json({ message: 'Invalid refresh token', error: error.message });
  }
};

export const logout = async (req: Request, res: Response) => {
  const cookies = parseCookies(req);
  const token = cookies.refreshToken || req.body?.refreshToken;

  if (token) {
    try {
      await RefreshToken.deleteOne({ token });
    } catch (err) {
      console.error('Failed to revoke refresh token:', err);
    }
  }

  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: true,
    sameSite: 'lax'
  });
  res.clearCookie('hasRefreshToken', {
    secure: true,
    sameSite: 'lax'
  });

  res.status(200).json({ message: 'Logged out successfully' });
};

const RESET_CODE_MINUTES = 15;
const RESET_CODE_MAX_TRIES = 5;
const RESET_CODE_RESEND_SECONDS = 60;
const RESET_SENT = 'If this email has an account, a reset code has been sent to it.';

/** Emails a 6-digit code (kept only as a hash, valid 15 minutes). Same answer whether or not the email exists. */
export const forgotPassword = async (req: Request, res: Response) => {
  const { email } = req.body;
  if (typeof email !== 'string' || !email.trim()) {
    return res.status(400).json({ message: 'Enter your email' });
  }
  try {
    const user = await User.findOne({ email: email.trim() }).select('+resetCodeSentAt');
    if (!user) return res.status(200).json({ message: RESET_SENT });
    if (user.resetCodeSentAt && Date.now() - user.resetCodeSentAt.getTime() < RESET_CODE_RESEND_SECONDS * 1000) {
      return res.status(429).json({ message: 'A code was sent a moment ago. Please wait a minute before asking again.' });
    }

    const resetCode = crypto.randomInt(100000, 1000000).toString();
    user.resetCodeHash = await bcrypt.hash(resetCode, 10);
    user.resetCodeExpires = new Date(Date.now() + RESET_CODE_MINUTES * 60 * 1000);
    user.resetCodeTries = 0;
    user.resetCodeSentAt = new Date();
    await user.save();

    const emailHtml = `
      <h3>ShineStaff Password Reset</h3>
      <p>Hello ${user.name},</p>
      <p>You requested a password reset. Your reset code is:</p>
      <h2 style="color: #2563EB;">${resetCode}</h2>
      <p>This code expires in ${RESET_CODE_MINUTES} minutes. If you did not request this, please ignore this email.</p>
    `;

    await sendMail(user.email, 'Password Reset Code - ShineStaff', emailHtml);

    res.status(200).json({ message: RESET_SENT });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/** Sets a new password with the emailed code; ends every login session of that account. */
export const resetPassword = async (req: Request, res: Response) => {
  const { email, code, newPassword } = req.body;
  if (typeof email !== 'string' || typeof code !== 'string' || !email.trim() || !code.trim()) {
    return res.status(400).json({ message: 'Email and reset code are required' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
  }
  const invalid = 'Invalid or expired reset code';
  try {
    const user = await User.findOne({ email: email.trim() }).select('+resetCodeHash +resetCodeExpires +resetCodeTries');
    if (!user || !user.resetCodeHash || !user.resetCodeExpires || user.resetCodeExpires.getTime() < Date.now()) {
      return res.status(400).json({ message: invalid });
    }
    if ((user.resetCodeTries ?? 0) >= RESET_CODE_MAX_TRIES) {
      return res.status(429).json({ message: 'Too many wrong codes. Please ask for a new code.' });
    }
    if (!(await bcrypt.compare(code.trim(), user.resetCodeHash))) {
      user.resetCodeTries = (user.resetCodeTries ?? 0) + 1;
      await user.save();
      return res.status(400).json({ message: invalid });
    }

    user.password = await bcrypt.hash(newPassword, await bcrypt.genSalt(10));
    user.resetCodeHash = null;
    user.resetCodeExpires = null;
    user.resetCodeTries = 0;
    await user.save();
    await RefreshToken.deleteMany({ userId: user._id });

    res.status(200).json({ message: 'Password reset successfully' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const getProfile = async (req: AuthRequest, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(200).json(user);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const updateProfile = async (req: AuthRequest, res: Response) => {
  const { name, phone, address, photoDataUrl } = req.body;
  if (!req.user) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (phone && phone !== user.phone) {
      const checked = await staffPhoneToSave(phone, user._id.toString());
      if ('error' in checked) return res.status(checked.status).json({ message: checked.error });
      user.phone = checked.phone;
    }
    user.name = name || user.name;
    user.address = address || user.address;

    if (photoDataUrl) {
      const uploadedUrl = await uploadToCloudinary(photoDataUrl, 'profile_photos');
      user.photo = uploadedUrl;
    }

    await user.save();
    res.status(200).json({ message: 'Profile updated successfully', user });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

export const subscribePush = async (req: AuthRequest, res: Response) => {
  const { subscription } = req.body;
  if (!req.user) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.pushSubscriptions) {
      user.pushSubscriptions = [];
    }

    const exists = user.pushSubscriptions.some(
      (sub: any) => sub.endpoint === subscription.endpoint
    );

    if (!exists) {
      user.pushSubscriptions.push(subscription);
      await user.save();
    }

    res.status(200).json({ message: 'Push subscription registered successfully' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};
