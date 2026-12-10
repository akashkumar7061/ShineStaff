import mongoose, { Schema, Document } from 'mongoose';

export interface IJob extends Document {
  title: string;
  description?: string;
  company: 'SofaShine' | 'CleanCruisers';
  workerId: mongoose.Types.ObjectId;
  clientName: string;
  clientPhone: string;
  address: string;
  locationName?: string;
  price?: number;
  date?: string;
  timeSlot?: string;
  location?: {
    lat: number;
    lng: number;
  };
  status: 'pending' | 'accepted' | 'rejected' | 'started' | 'completed' | 'cancelled' | 'postponed' | 'rescheduled' | 'pending_reschedule' | 'waitlist' | 'on_the_way' | 'missed';
  postponeReason?: string;
  rescheduleReason?: string;
  rescheduleCategory?: 'rain' | 'vehicle_breakdown' | 'worker_unavailable' | 'customer_rescheduled' | 'job_overrun' | 'other';
  timeFlexibility?: 'fixed' | 'flexible';
  preferredDate?: string;
  preferredTimeSlot?: string;
  contactStatus?: 'pending' | 'called' | 'agreed' | 'unreachable';
  isRecoverySlot?: boolean;
  originalDate?: string;
  originalTimeSlot?: string;
  beforePhoto?: string;
  beforePhotoTime?: Date;
  beforePhotoGPS?: {
    lat: number;
    lng: number;
  };
  afterPhoto?: string;
  afterPhotos?: string[];
  afterPhotoTime?: Date;
  afterPhotoGPS?: {
    lat: number;
    lng: number;
  };
  startedAt?: Date;
  completedAt?: Date;
  acceptedAt?: Date;
  rejectedAt?: Date;
  notificationSentAt?: Date;
  notificationDeliveredAt?: Date;
  fuelKmsTravelled?: number;
  fuelAllowance?: number;
  workerNotes?: string;
  cancelReason?: string;
  paymentStatus?: 'pending' | 'received' | 'outstanding';
  paymentMode?: 'cash' | 'upi_online' | 'not_selected';
  rating?: number;

  visitId?: string;
  alternatePhone?: string;
  clientEmail?: string;
  serviceCategory?: string;
  estimatedDuration?: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  notes?: string;
  specialInstructions?: string;
  createdBy?: mongoose.Types.ObjectId;
  attachments?: string[];
  fromLocation?: string;
  toLocation?: string;

  adminCompleted?: boolean;
  adminCompletedBy?: mongoose.Types.ObjectId;
  adminCompletedByName?: string;
  adminCompletionReason?: string;
  adminCompletionRemarks?: string;
  adminCompletionIP?: string;
  adminCompletionWorkerConfirmed?: boolean;
  /** 'app' for requests from the customer app (default: made by the admin). */
  source?: 'admin' | 'app';
  /** The app's idempotency key: the same clientRef never makes a second job. */
  clientRef?: string;
  /** Everything the customer app needs on top of the job (contract §2). */
  app?: IJobApp;
  timeline?: Array<{
    status: string;
    timestamp: Date;
    remarks?: string;
    updatedBy?: string;
    /** Shown to the customer in the app's booking history. */
    customerNote?: string;
    /** The customer-facing status at that moment (contract status values). */
    appStatus?: string;
  }>;
}

/** Customer-app details of a job. Bill, offers and requests are stored in
 *  the contract's own shapes (docs/API_CONTRACT.md in the app repo). */
export interface IJobApp {
  ref: string; // the booking ID the customer sees, e.g. CC-7K4Q2X9M
  phone: string; // the verified booker
  serviceId: string;
  detailing?: boolean; // needs a worker with the detailing skill
  carType: 'hatchback' | 'sedan' | 'suv' | 'luxury';
  carModel: string;
  extras: Array<{ id: string; qty: number }>;
  startMinute: number;
  durationMinutes: number;
  lunchPause: boolean;
  holdUntil?: Date | null; // a request holds its time until then (H6)
  confirmBy?: Date | null;
  addressId?: mongoose.Types.ObjectId | null;
  address: any; // contract Address snapshot
  coverage: 'covered' | 'notCovered' | 'unverified';
  notes: string;
  recipient?: any | null;
  bill: any; // contract Bill
  couponCode?: string | null;
  creditUsed: number;
  planSubId?: mongoose.Types.ObjectId | null;
  needsReassign: boolean;
  teamMessage?: string | null;
  offer?: any | null; // contract TimeOffer
  pendingChange?: any | null; // contract PendingChange
  openRequest?: any | null; // contract OpenRequest
  adminReminder?: { key: string; at: Date; count: number } | null;
  unableToServe: boolean; // admin rejected the request (shown as such)
  invoice?: { number: string; url: string } | null;
  /** When an admin sent the invoice by hand (WhatsApp test mode, or the automatic send failed). */
  invoiceHandSentAt?: Date | null;
  /** The customer deleted their app account: the job stays for the
   *  accounts (invoice), but no app account sees it any more. */
  accountDeletedAt?: Date | null;
}

const JobSchema = new Schema<IJob>({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  company: { type: String, enum: ['SofaShine', 'CleanCruisers'], required: true },
  workerId: { type: Schema.Types.ObjectId, ref: 'User', required: false },
  clientName: { type: String, required: true },
  clientPhone: { type: String, required: true },
  address: { type: String, default: '' },
  locationName: { type: String, default: '' },
  price: { type: Number, min: [0, 'Price cannot be negative'], default: 0 },
  date: { type: String, default: '' },
  timeSlot: { type: String, default: '' },
  location: {
    lat: { type: Number },
    lng: { type: Number }
  },
  status: { type: String, enum: ['pending', 'accepted', 'rejected', 'started', 'completed', 'cancelled', 'postponed', 'rescheduled', 'pending_reschedule', 'waitlist', 'on_the_way', 'missed'], default: 'pending' },
  postponeReason: { type: String, default: '' },
  rescheduleReason: { type: String, default: '' },
  rescheduleCategory: { type: String, default: '' },
  timeFlexibility: { type: String, enum: ['fixed', 'flexible'], default: 'fixed' },
  preferredDate: { type: String, default: '' },
  preferredTimeSlot: { type: String, default: '' },
  contactStatus: { type: String, enum: ['pending', 'called', 'agreed', 'unreachable'], default: 'pending' },
  isRecoverySlot: { type: Boolean, default: false },
  originalDate: { type: String, default: '' },
  originalTimeSlot: { type: String, default: '' },
  beforePhoto: { type: String, default: '' },
  beforePhotoTime: { type: Date },
  beforePhotoGPS: {
    lat: { type: Number },
    lng: { type: Number }
  },
  afterPhoto: { type: String, default: '' },
  afterPhotos: { type: [String], default: [] },
  afterPhotoTime: { type: Date },
  afterPhotoGPS: {
    lat: { type: Number },
    lng: { type: Number }
  },
  startedAt: { type: Date },
  completedAt: { type: Date },
  acceptedAt: { type: Date },
  rejectedAt: { type: Date },
  notificationSentAt: { type: Date },
  notificationDeliveredAt: { type: Date },
  fuelKmsTravelled: { type: Number, default: 0 },
  fuelAllowance: { type: Number, default: 0 },
  workerNotes: { type: String, default: '' },
  cancelReason: { type: String, default: '' },
  paymentStatus: { type: String, enum: ['pending', 'received', 'outstanding'], default: 'pending' },
  paymentMode: { type: String, enum: ['cash', 'upi_online', 'not_selected'], default: 'not_selected' },
  rating: { type: Number, min: 1, max: 5 },

  visitId: { type: String, default: '' },
  alternatePhone: { type: String, default: '' },
  clientEmail: { type: String, default: '' },
  serviceCategory: { type: String, default: '' },
  estimatedDuration: { type: String, default: '' },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent'], default: 'medium' },
  landmark: { type: String, default: '' },
  city: { type: String, default: '' },
  state: { type: String, default: '' },
  pincode: { type: String, default: '' },
  notes: { type: String, default: '' },
  specialInstructions: { type: String, default: '' },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  attachments: { type: [String], default: [] },
  fromLocation: { type: String, default: '' },
  toLocation: { type: String, default: '' },

  adminCompleted: { type: Boolean, default: false },
  adminCompletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  adminCompletedByName: { type: String, default: '' },
  adminCompletionReason: { type: String, default: '' },
  adminCompletionRemarks: { type: String, default: '' },
  adminCompletionIP: { type: String, default: '' },
  adminCompletionWorkerConfirmed: { type: Boolean, default: false },
  timeline: [{
    status: { type: String },
    timestamp: { type: Date, default: Date.now },
    remarks: { type: String, default: '' },
    updatedBy: { type: String, default: '' },
    customerNote: { type: String },
    appStatus: { type: String }
  }],
  source: { type: String, enum: ['admin', 'app'], default: 'admin' },
  clientRef: { type: String },
  app: {
    type: new Schema({
      ref: { type: String, required: true },
      phone: { type: String, required: true },
      serviceId: { type: String, required: true },
      detailing: { type: Boolean, default: false },
      carType: { type: String, enum: ['hatchback', 'sedan', 'suv', 'luxury'], required: true },
      carModel: { type: String, default: '' },
      extras: [{ _id: false, id: String, qty: Number }],
      startMinute: { type: Number, required: true },
      durationMinutes: { type: Number, required: true },
      lunchPause: { type: Boolean, default: false },
      holdUntil: { type: Date, default: null },
      confirmBy: { type: Date, default: null },
      addressId: { type: Schema.Types.ObjectId, ref: 'AppAddress', default: null },
      address: { type: Schema.Types.Mixed, required: true },
      coverage: { type: String, enum: ['covered', 'notCovered', 'unverified'], default: 'unverified' },
      notes: { type: String, default: '' },
      recipient: { type: Schema.Types.Mixed, default: null },
      bill: { type: Schema.Types.Mixed, required: true },
      accountDeletedAt: { type: Date, default: null },
      couponCode: { type: String, default: null },
      creditUsed: { type: Number, default: 0 },
      planSubId: { type: Schema.Types.ObjectId, ref: 'AppPlanSubscription', default: null },
      needsReassign: { type: Boolean, default: false },
      teamMessage: { type: String, default: null },
      offer: { type: Schema.Types.Mixed, default: null },
      pendingChange: { type: Schema.Types.Mixed, default: null },
      openRequest: { type: Schema.Types.Mixed, default: null },
      // Last 'still waiting' reminder to the admins (src/app/inboxReminders.ts).
      adminReminder: { type: Schema.Types.Mixed, default: null },
      unableToServe: { type: Boolean, default: false },
      invoice: { type: Schema.Types.Mixed, default: null },
      invoiceHandSentAt: { type: Date, default: null },
    }, { _id: false }),
    default: undefined
  }
}, {
  timestamps: true
});

// High-speed compound indexes for instant dashboard and query loading
JobSchema.index({ company: 1, date: -1, status: 1 });
JobSchema.index({ workerId: 1, date: -1 });
JobSchema.index({ date: -1, status: 1 });
JobSchema.index({ status: 1, startedAt: -1 });
JobSchema.index({ createdAt: -1 });
JobSchema.index({ clientPhone: 1 });
JobSchema.index({ source: 1, status: 1, date: 1 });
JobSchema.index({ 'app.phone': 1, date: -1 });
// The app's idempotency key: unique among app jobs only.
JobSchema.index({ clientRef: 1 }, { unique: true, partialFilterExpression: { clientRef: { $type: 'string' } } });
JobSchema.index({ 'app.ref': 1 }, { unique: true, partialFilterExpression: { 'app.ref': { $type: 'string' } } });
JobSchema.index({ 'app.planSubId': 1 }, { sparse: true });

export default mongoose.model<IJob>('Job', JobSchema);
