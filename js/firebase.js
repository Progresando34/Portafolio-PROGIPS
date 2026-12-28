import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAsJChZON5Ap2daDciNsVUeStBbg-unPzg",
  authDomain: "cotisalud.firebaseapp.com",
  projectId: "cotisalud",
  storageBucket: "cotisalud.firebasestorage.app",
  messagingSenderId: "635783090048",
  appId: "1:635783090048:web:13e4e1220885d1bd217b65"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
