import mongoose, { Schema, Document } from 'mongoose';

export interface IUser extends Document {
  name: string;
  email: string;
  password?: string;
  role: 'admin' | 'worker';
  company: 'SofaShine' | 'CleanCruisers' | 'Both';
  photo?: string;
  phone: string;
  address?: string;
  aadhaarNumber?: string;
  joiningDate: Date;
  dailySalary: number;
  monthlySalary: number;
  status: 'active' | 'inactive';
  /** When the worker left the company. The account stays, so old bookings,
   *  attendance and salary records keep the name. Always 'inactive' too. */
  leftAt?: Date | null;
  weeklyHoliday?: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday' | 'None';
  currentLocation?: {
    lat: number;
    lng: number;
  };
  homeLocation?: {
    address?: string;
    lat?: number;
    lng?: number;
  };
  lastActive?: Date;
  /** What this worker can do beyond washes (e.g. 'detailing'); the customer
   *  app only assigns detailing jobs to workers with that skill. */
  skills?: string[];
  /** Forgot-password code (bcrypt hash), when it expires, wrong tries and when it was sent. */
  resetCodeHash?: string | null;
  resetCodeExpires?: Date | null;
  resetCodeTries?: number;
  resetCodeSentAt?: Date | null;
  pushSubscriptions?: Array<{
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  }>;
}

const UserSchema = new Schema<IUser>({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['admin', 'worker'], required: true },
  company: { type: String, enum: ['SofaShine', 'CleanCruisers', 'Both'], required: true },
  photo: { type: String, default: '' },
  phone: { type: String, required: true },
  address: { type: String, default: '' },
  aadhaarNumber: { type: String, default: '' },
  joiningDate: { type: Date, default: Date.now },
  dailySalary: { type: Number, default: 0 },
  monthlySalary: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  leftAt: { type: Date, default: null },
  weeklyHoliday: { 
    type: String, 
    enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'None'], 
    default: 'None' 
  },
  currentLocation: {
    lat: { type: Number },
    lng: { type: Number }
  },
  homeLocation: {
    address: { type: String, default: '' },
    lat: { type: Number },
    lng: { type: Number }
  },
  lastActive: { type: Date },
  skills: { type: [String], default: [] },
  // Never sent back with a user (select: false).
  resetCodeHash: { type: String, default: null, select: false },
  resetCodeExpires: { type: Date, default: null, select: false },
  resetCodeTries: { type: Number, default: 0, select: false },
  resetCodeSentAt: { type: Date, default: null, select: false },
  pushSubscriptions: {
    type: [{
      endpoint: { type: String, required: true },
      keys: {
        p256dh: { type: String, required: true },
        auth: { type: String, required: true }
      }
    }],
    default: []
  }
}, {
  timestamps: true
});

UserSchema.index({ role: 1, company: 1, status: 1 });

export default mongoose.model<IUser>('User', UserSchema);
