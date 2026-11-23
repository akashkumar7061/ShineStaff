// Settings for the customer app and its rules (parity spec sections H, I, J).
// One document (settingsId 'app'), separate from the existing global
// Settings so the staff system is untouched. Times are minutes after
// midnight. Every figure the owner hasn't confirmed is marked ASSUMPTION in
// the seed and is meant to be edited from the admin screens.

import mongoose, { Schema, Document } from 'mongoose';
import { DEFAULT_TEMPLATES, MessageTemplate, TEMPLATE_KINDS } from '../messageTemplates';

export interface IAppSettings extends Document {
  settingsId: string;
  // Working hours (owner: 8 AM – 6 PM) and the start-time grid.
  open: number;
  close: number;
  firstArrival: number;
  slotStep: number;
  minLeadMinutes: number;
  bookingWindowDays: number;
  // Worker day.
  travelMinutes: number;
  bufferMinutes: number;
  lunchMinutes: number;
  lunchFrom: number;
  lunchTo: number;
  maxLegKm: number; // old desk rule (spec K), used by the suggested worker
  // Requests.
  confirmWithinMinutes: number;
  pendingLimit: number;
  // Cost model and the margin floor (J1).
  workerCostPerMinute: number;
  travelCostPerTrip: number;
  marginFloor: number;
  gstRate: number;
  // Cancel policy and fees.
  cancelFreeHours: number;
  cancelFeeHours: number;
  cancelFee: number;
  // CleanCredit (J4) and automatic offers (J3).
  cashbackPercent: number;
  creditExpiryDays: number;
  referralReward: number;
  referralMinBill: number;
  rainCredit: number;
  sameBuildingOff: number;
  secondCarOff: number;
  // Plans (J5), offers and on-site changes.
  planMissExtensionDays: number;
  offerHours: number;
  changeMinutes: number;
  // Where we serve.
  coveredPincodePrefixes: string[];
  planPincodes: string[];
  // Customer-facing contact and GST invoice details (to be filled in).
  supportWhatsApp: string;
  gstin: string;
  legalName: string;
  invoiceAddress: string;
  sacCode: string;
  invoicePrefix: string;
  invoiceSeq: number;
  catalogVersion: string;
  minAppVersion: string;
  // Ready texts the team sends to customers (G5); see ../messageTemplates.ts.
  messageTemplates: MessageTemplate[];
}

const n = (def: number) => ({ type: Number, default: def });

const AppSettingsSchema = new Schema<IAppSettings>(
  {
    settingsId: { type: String, default: 'app', unique: true },
    open: n(8 * 60),
    close: n(18 * 60),
    firstArrival: n(8 * 60 + 30),
    slotStep: n(30),
    minLeadMinutes: n(120),
    bookingWindowDays: n(14),
    travelMinutes: n(25),
    bufferMinutes: n(15),
    lunchMinutes: n(30),
    lunchFrom: n(12 * 60 + 30),
    lunchTo: n(15 * 60),
    maxLegKm: n(25),
    confirmWithinMinutes: n(120),
    pendingLimit: n(2),
    workerCostPerMinute: n(17000 / 26 / 570),
    travelCostPerTrip: n(69),
    marginFloor: n(60),
    gstRate: n(18),
    cancelFreeHours: n(4),
    cancelFeeHours: n(2),
    cancelFee: n(100),
    cashbackPercent: n(5),
    creditExpiryDays: n(60),
    referralReward: n(100),
    referralMinBill: n(449),
    rainCredit: n(50),
    sameBuildingOff: n(50),
    secondCarOff: n(75),
    planMissExtensionDays: n(7),
    offerHours: n(12),
    changeMinutes: n(30),
    coveredPincodePrefixes: { type: [String], default: [] },
    planPincodes: { type: [String], default: [] },
    supportWhatsApp: { type: String, default: '' },
    gstin: { type: String, default: '' },
    legalName: { type: String, default: '' },
    invoiceAddress: { type: String, default: '' },
    sacCode: { type: String, default: '' },
    invoicePrefix: { type: String, default: 'CC/26-27/' },
    invoiceSeq: n(0),
    catalogVersion: { type: String, default: '' },
    minAppVersion: { type: String, default: '1.0.0' },
    messageTemplates: {
      type: [{ _id: false, id: String, kind: { type: String, enum: TEMPLATE_KINDS }, label: String, text: String }],
      default: () => DEFAULT_TEMPLATES.map((t) => ({ ...t })),
    },
  },
  { timestamps: true }
);

export const AppSettings = mongoose.model<IAppSettings>('AppSettings', AppSettingsSchema);

/** The one settings document (created with defaults if missing). */
export const appSettings = async (): Promise<IAppSettings> =>
  (await AppSettings.findOne({ settingsId: 'app' })) ??
  (await AppSettings.create({ settingsId: 'app' }));
