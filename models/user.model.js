import mongoose from "mongoose";
const userSchema = new mongoose.Schema({
    name:{type:String, required:[true, 'user name is required'],
    trim: true,
    minlength: [3, 'user name must be at least 3 characters long'],
    maxlength: [50, 'user name must be at most 50 characters long'],
},
email: {
    type: String,
    required: [true, 'user email is required'],
    unique: true,
    trim: true,
    lowercase: true,
    match: [/\S+@\S+\.\S+/, 'user email is invalid'],            
},
password: {
    type: String,
    required: [true, 'user password is required'],
    minlength: [6, 'user password must be at least 6 characters long'],
    maxlength: [100, 'user password must be at most 100 characters long'], 
},
// Password reset. select: false keeps these out of every normal query and response.
resetTokenHash: { type: String, select: false, index: { sparse: true } },
resetTokenExpires: { type: Date, select: false },
resetRequestedAt: { type: Date, select: false },
passwordChangedAt: { type: Date, select: false },
// AI emails are opt-in: nothing about a user goes to Gemini for emails until they turn one on.
aiPrefs: {
    reminderTips: { type: Boolean, default: false },
    monthlySummary: { type: Boolean, default: false },
    language: { type: String, default: 'en' },
},
// The month (YYYY-MM) of the last monthly summary, so a retried run never sends it twice.
summarySentFor: { type: String },

}, { timestamps: true });
const User = mongoose.model('User', userSchema);
export default User;