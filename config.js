// Firebase project settings.
// Firebase console → Project settings → General → Your apps → Web app → "SDK setup and configuration" → Config.
// These are not secret: access is controlled by firestore.rules.
export const firebaseConfig = {
  apiKey: "AIzaSyBtFkr4vEuj0_XtSN3gGXh1i7kUzrsvyOw",
  authDomain: "fiesta-hub-68418.firebaseapp.com",
  projectId: "fiesta-hub-68418",
  storageBucket: "fiesta-hub-68418.firebasestorage.app",
  messagingSenderId: "298154868011",
  appId: "1:298154868011:web:611364bdae4dcfd132d96e"
};

// Emails that are always admins, even before anyone is added on the Access page.
// Keep this list identical to bootstrapAdmin() in firestore.rules.
export const ADMIN_EMAILS = [
  "rhdptmej0102@gmail.com"
];

// Google Calendar on Home: the Web OAuth client ID from Google Cloud → APIs & Services → Credentials
// (not secret; its secret lives only on the server as GCAL_CLIENT_SECRET). Empty = the Connect button stays hidden.
export const GCAL_CLIENT_ID = "298154868011-6c4o8l1btk71m2jfv45c3ir4avt5ksai.apps.googleusercontent.com";

// Request emails (optional, free): paste the web app URL from tools/email-hook.gs once it's deployed,
// and the same key you set in that script. Left empty, the site offers to open a pre-filled email instead.
export const EMAIL_HOOK = {
  url: "",
  key: ""
};
