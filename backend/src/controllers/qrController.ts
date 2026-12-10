import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import QRCode from '../models/QRCode';
import Settings from '../models/Settings';
import { logAudit } from '../utils/auditLog';

// 1. Verify Security Password for Admin QR Management
export const verifySecurityPassword = async (req: AuthRequest, res: Response) => {
  const { password } = req.body;
  try {
    const settings = await Settings.findOne({ settingsId: 'global' });
    const currentPass = settings?.qrSecurityPassword || '';
    // No password yet, or still the old shipped default: let the (already
    // logged-in) admin in, and tell the screen to ask for a new one now.
    if (!currentPass || currentPass === 'admin123') {
      return res.json({
        verified: true,
        needsSetup: true,
        message: 'Please set your own security password now (Change security password).',
      });
    }
    if (password === currentPass) {
      return res.json({ verified: true, message: 'Security password verified successfully.' });
    } else {
      return res.status(401).json({ verified: false, message: 'Invalid security password. Access denied.' });
    }
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 2. Update Security Password
export const updateSecurityPassword = async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  try {
    if (!newPassword || newPassword.trim().length < 4) {
      return res.status(400).json({ message: 'New security password must be at least 4 characters long.' });
    }

    let settings = await Settings.findOne({ settingsId: 'global' });
    if (!settings) {
      settings = await Settings.create({ settingsId: 'global' });
    }

    // The first password can be set without a current one; after that the
    // current one is required. 'admin123' is never accepted as a new one.
    const stored = settings.qrSecurityPassword || '';
    // The old shipped default counts as "not set".
    const currentPass = stored === 'admin123' ? '' : stored;
    if (newPassword.trim().toLowerCase() === 'admin123') {
      return res.status(400).json({ message: 'Choose a password other than admin123.' });
    }
    if (currentPass && currentPassword !== currentPass) {
      return res.status(401).json({ message: 'Incorrect current security password.' });
    }

    settings.qrSecurityPassword = newPassword.trim();
    await settings.save();

    logAudit(req, {
      action: 'updated',
      entityType: 'Settings',
      entityId: settings._id.toString(),
      summary: 'Updated QR Payment Management security password'
    });

    res.json({ message: 'Security password updated successfully.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 3. Get All Saved QR Codes
export const getQRCodes = async (req: AuthRequest, res: Response) => {
  try {
    const qrs = await QRCode.find().sort({ isDefault: -1, createdAt: -1 });
    res.json(qrs);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 4. Get Active Mapped QR Code for Worker Payment Screen by Company
export const getCompanyActiveQR = async (req: AuthRequest, res: Response) => {
  try {
    // Return ONLY the active QR code that Admin explicitly set as Default/Primary (isDefault: true)
    const qr = await QRCode.findOne({ isDefault: true, isActive: true });

    if (!qr) {
      return res.status(404).json({ message: 'No default active QR Code configured by Admin.' });
    }

    res.json(qr);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 5. Add New QR Code
export const createQRCode = async (req: AuthRequest, res: Response) => {
  const { name, company, accountHolder, upiId, bankName, qrImage, description, isDefault } = req.body;
  try {
    if (!name || !accountHolder || !upiId || !qrImage) {
      return res.status(400).json({ message: 'Name, Account Holder, UPI ID, and QR Image are required fields.' });
    }

    if (isDefault) {
      await QRCode.updateMany({}, { isDefault: false });
    }

    const newQR = new QRCode({
      name,
      company: company || 'All',
      accountHolder,
      upiId,
      bankName: bankName || '',
      qrImage,
      description: description || '',
      isActive: true,
      isDefault: isDefault || false,
      createdBy: req.user?.id
    });

    await newQR.save();

    logAudit(req, {
      action: 'created',
      entityType: 'QRCode',
      entityId: newQR._id.toString(),
      summary: `Added new QR Code: ${name} (${company}) - ${upiId}`
    });

    res.status(201).json(newQR);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 6. Update Existing QR Code
export const updateQRCode = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { name, company, accountHolder, upiId, bankName, qrImage, description, isActive, isDefault } = req.body;
  try {
    const qr = await QRCode.findById(id);
    if (!qr) {
      return res.status(404).json({ message: 'QR Code not found.' });
    }

    if (isDefault) {
      await QRCode.updateMany({ _id: { $ne: id } }, { isDefault: false });
    }

    qr.name = name || qr.name;
    qr.company = company || qr.company;
    qr.accountHolder = accountHolder || qr.accountHolder;
    qr.upiId = upiId || qr.upiId;
    qr.bankName = bankName !== undefined ? bankName : qr.bankName;
    qr.qrImage = qrImage || qr.qrImage;
    qr.description = description !== undefined ? description : qr.description;
    if (isActive !== undefined) qr.isActive = isActive;
    if (isDefault !== undefined) qr.isDefault = isDefault;

    await qr.save();

    logAudit(req, {
      action: 'updated',
      entityType: 'QRCode',
      entityId: qr._id.toString(),
      summary: `Updated QR Code: ${qr.name} (${qr.company})`
    });

    res.json(qr);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 7. Delete QR Code
export const deleteQRCode = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  try {
    const qr = await QRCode.findById(id);
    if (!qr) {
      return res.status(404).json({ message: 'QR Code not found.' });
    }

    await QRCode.findByIdAndDelete(id);

    logAudit(req, {
      action: 'deleted',
      entityType: 'QRCode',
      entityId: id,
      summary: `Deleted QR Code: ${qr.name} (${qr.upiId})`
    });

    res.json({ message: 'QR Code deleted successfully.' });
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// 8. Toggle Active / Set Default Status
export const setActiveQR = async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { isActive, isDefault } = req.body;
  try {
    const qr = await QRCode.findById(id);
    if (!qr) {
      return res.status(404).json({ message: 'QR Code not found.' });
    }

    if (isDefault) {
      await QRCode.updateMany({ _id: { $ne: id } }, { isDefault: false });
      qr.isDefault = true;
      qr.isActive = true;
    } else if (isActive !== undefined) {
      qr.isActive = isActive;
    }

    await qr.save();

    logAudit(req, {
      action: 'updated',
      entityType: 'QRCode',
      entityId: id,
      summary: `Toggled active/default status for QR Code: ${qr.name}`
    });

    res.json(qr);
  } catch (error: any) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};
