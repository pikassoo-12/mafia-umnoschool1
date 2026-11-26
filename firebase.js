
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
const firebaseConfig = {
    apiKey: "AIzaSyBzsaWFyV60qSdoic4Wch4zdR8Sh5emNvk",
    authDomain: "mafia-umnoschool.firebaseapp.com",
    databaseURL: "https://mafia-umnoschool-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "mafia-umnoschool",
    storageBucket: "mafia-umnoschool.firebasestorage.app",
    messagingSenderId: "716316227680",
    appId: "1:716316227680:web:c436ea0b3c65f2af51eb05"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const db = getDatabase(app);

export { app, auth, db };
