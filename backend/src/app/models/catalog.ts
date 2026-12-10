// The CleanCruisers service catalog the customer app sells (contract
// `GET /catalog`): services with per-car prices and durations, extras, and
// monthly plans. Admin edits these; the app and the bill read them.
//
// Material costs are internal (margin floor, J1 in the parity spec) and are
// never sent to customers.

import mongoose, { Schema, Document } from 'mongoose';

export const CAR_TYPES = ['hatchback', 'sedan', 'suv', 'luxury'] as const;
export type CarType = (typeof CAR_TYPES)[number];
export type PerCar = Record<CarType, number>;

const perCar = {
  hatchback: { type: Number, required: true, min: 0 },
  sedan: { type: Number, required: true, min: 0 },
  suv: { type: Number, required: true, min: 0 },
  luxury: { type: Number, required: true, min: 0 },
};

export interface ICatalogExtra {
  id: string;
  name: string;
  price: number;
  maxQty: number;
  unit?: string | null;
  minutes: number;
  materialCost: number;
}

export interface ICatalogService extends Document {
  serviceId: string; // e.g. 'wash-full'
  category: 'wash' | 'detailing';
  name: string;
  active: boolean;
  prices: PerCar;
  durationMinutes: PerCar;
  materialCost: number;
  extras: ICatalogExtra[];
  sortOrder: number;
}

const CatalogServiceSchema = new Schema<ICatalogService>(
  {
    serviceId: { type: String, required: true, unique: true, trim: true },
    category: { type: String, enum: ['wash', 'detailing'], required: true },
    name: { type: String, required: true, trim: true },
    active: { type: Boolean, default: true },
    prices: perCar,
    durationMinutes: perCar,
    materialCost: { type: Number, default: 0, min: 0 },
    extras: [
      {
        _id: false,
        id: { type: String, required: true },
        name: { type: String, required: true },
        price: { type: Number, required: true, min: 0 },
        maxQty: { type: Number, default: 1, min: 1 },
        unit: { type: String, default: null },
        minutes: { type: Number, default: 0, min: 0 },
        materialCost: { type: Number, default: 0, min: 0 },
      },
    ],
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const CatalogService = mongoose.model<ICatalogService>('AppCatalogService', CatalogServiceSchema);

export interface ICatalogPlan extends Document {
  planId: string; // e.g. 'monthly-3'
  name: string;
  serviceId: string; // the wash each visit gets
  visits: number;
  days: number;
  prices: PerCar;
  includes: string[];
  onlyInAreas: boolean; // sold only in admin-enabled pincodes
  active: boolean;
}

const CatalogPlanSchema = new Schema<ICatalogPlan>(
  {
    planId: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true },
    serviceId: { type: String, required: true },
    visits: { type: Number, required: true, min: 1 },
    days: { type: Number, required: true, min: 1 },
    prices: perCar,
    includes: { type: [String], default: [] },
    onlyInAreas: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const CatalogPlan = mongoose.model<ICatalogPlan>('AppCatalogPlan', CatalogPlanSchema);
