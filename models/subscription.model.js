import mongoose from 'mongoose';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR'];
export const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'];
export const CATEGORIES = ['entertainment', 'productivity', 'education', 'health', 'other'];

const subscriptionSchema = new mongoose.Schema(
	{
		name: {
			type: String,
			required: [true, 'subscription name is required'],
			trim: true,
			minlength: [3, 'subscription name must be at least 3 characters long'],
			maxlength: [50, 'subscription name must be at most 50 characters long'],
		},
		price: {
			type: Number,
			required: [true, 'subscription price is required'],
			min: [0, 'subscription price must be a positive number'],
		},
		currency: {
			type: String,
			enum: CURRENCIES,
			default: 'INR',
		},
		frequency: {
			type: String,
			enum: FREQUENCIES,
			required: [true, 'subscription frequency is required'],
		},
		category: {
			type: String,
			enum: CATEGORIES,
			required: [true, 'subscription category is required'],
		},
		paymentMethod: {
			type: String,
			trim: true,
			required: [true, 'subscription payment method is required'],
		},
		status: {
			type: String,
			enum: ['active', 'expired', 'cancelled'],
			default: 'active',
		},
		startDate: {
			type: Date,
			required: [true, 'subscription start date is required'],
			validate: {
				validator(value) {
					return value <= new Date();
				},
				message: 'Subscription start date cannot be in the future',
			},
		},
		renewalDate: {
			type: Date,
			validate: {
				validator(value) {
					return !value || value > this.startDate;
				},
				message: 'Subscription renewal date cannot be before the start date',
			},
		},
		// Identifies the current reminder workflow run. Older runs see a different value and stop.
		reminderRun: {
			type: String,
		},
		// The server that run was scheduled on. Missing means scheduling has not succeeded yet.
		reminderHost: {
			type: String,
		},
		user: {
			type: mongoose.Schema.Types.ObjectId,
			ref: 'User',
			required: true,
			index: true,
		},
	},
	{ timestamps: true },
);

subscriptionSchema.pre('validate', function () {
	if (!this.renewalDate && this.startDate && this.frequency) {
		const renewalPeriods = {
			daily: 1,
			weekly: 7,
			monthly: 30,
			yearly: 365,
		};

		this.renewalDate = new Date(this.startDate);
		this.renewalDate.setDate(
			this.startDate.getDate() + renewalPeriods[this.frequency],
		);
		if (this.renewalDate < new Date()) {
			this.status = 'expired';
		}
	}
});

const Subscription = mongoose.model('Subscription', subscriptionSchema);

export default Subscription;
