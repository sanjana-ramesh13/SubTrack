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
}

}, { timestamps: true });
const User = mongoose.model('User', userSchema);
export default User;