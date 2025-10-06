 // app.js — Cluster-based Suspicion Score System
// Login count updates all users with same email, suspicion/duplicates update via cluster

// Import Firebase SDK
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  getDoc,
  updateDoc,
  doc,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// Firebase Config
const firebaseConfig = {
  apiKey: "AIzaSyDjKipvmHrcLO2YVoy5q1NX55qh9ddkYhI",
  authDomain: "fakeaccountdetection-88c73.firebaseapp.com",
  projectId: "fakeaccountdetection-88c73",
  storageBucket: "fakeaccountdetection-88c73.firebasestorage.app",
  messagingSenderId: "258773329771",
  appId: "1:258773329771:web:305adda9c614b377ccce2e"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let userChart = null;

document.addEventListener("DOMContentLoaded", () => {
  const signupBtn = document.getElementById("signupBtn");
  const addUserBtn = document.getElementById("addUserBtn");
  const loginBtn = document.getElementById("loginBtn");
  const dashboardEl = document.getElementById("dashboard");
  const userListEl = document.getElementById("userList");
  const userChartCanvas = document.getElementById("userChart");

  // ---------- Suspicion Score ----------
  function calculateSuspicionScore(user, duplicateCount = 0) {
    let score = 0;
    score += duplicateCount * 2; // +2 for each duplicate
    score += (user.report_count || 0) * 3; // +3 per report
    if ((user.login_count || 0) > 5) score += 2; // +2 if logins > 5
    return score;
  }

  // ---------- BFS Cluster ----------
  async function updateCluster(email, device) {
    const querySnapshot = await getDocs(collection(db, "users"));
    // BFS cluster algorithm
    let allUsers = [];
    querySnapshot.forEach((docSnap) => {
      allUsers.push({ id: docSnap.id, ...docSnap.data() });
    });

    // BFS expansion
    let cluster = [];
    let queue = [];
    let visited = new Set();

    // start with email/device
    allUsers.forEach((u) => {
      if (u.email === email || u.device_id === device) {//searching
        cluster.push(u);
        queue.push(u);
        visited.add(u.id);
      }
    });

    while (queue.length > 0) {
      const current = queue.shift();
      allUsers.forEach((u) => {
        if (!visited.has(u.id)) {
          if (u.email === current.email || u.device_id === current.device_id) {
            cluster.push(u);
            queue.push(u);
            visited.add(u.id);
          }
        }
      });
    }

    const dupCount = cluster.length - 1;

    // Batch update all docs in cluster
    const batch = writeBatch(db);
    cluster.forEach((u) => {
      const newScore = calculateSuspicionScore(u, dupCount);
      const ref = doc(db, "users", u.id);
      batch.update(ref, {
        duplicate_count: dupCount,
        suspicion_score: newScore
      });
    });
    await batch.commit();

    console.log(`Cluster updated: ${cluster.length} users, duplicates=${dupCount}`);
  }

  // ---------- Report User ----------
  async function reportUser(userId) {
    try {
      const userRef = doc(db, "users", userId);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) return alert("User not found");

      const userData = userSnap.data();
      const newReportCount = (userData.report_count || 0) + 1;

      await updateDoc(userRef, { report_count: newReportCount });

      // update whole cluster
      await updateCluster(userData.email, userData.device_id);

      alert(`⚠️ ${userData.name} reported!`);
      await loadUsers();
    } catch (err) {
      console.error("reportUser error:", err);
      alert("Error reporting user: " + err.message);
    }
  }

  // ---------- Signup ----------
  if (signupBtn) {
    signupBtn.addEventListener("click", async () => {
      const email = document.getElementById("signupEmail")?.value || "";
      const password = document.getElementById("signupPassword")?.value || "";
      if (!email || !password) return alert("Enter email and password to signup.");

      try {
        await createUserWithEmailAndPassword(auth, email, password);
        alert("Signup successful!");
      } catch (err) {
        console.error("signup error:", err);
        alert("Signup error: " + err.message);
      }
    });
  }

  // ---------- Add User ----------
  if (addUserBtn) {
    addUserBtn.addEventListener("click", async () => {
      const name = document.getElementById("name")?.value || "";
      const device = document.getElementById("device")?.value || "";
      const email = auth.currentUser?.email || "guest";
      if (!name || !device) return alert("Enter Name and Device ID.");

      try {
        const newUser = {
          name,
          email,
          device_id: device,
          created_at: serverTimestamp(),
          login_count: 0,
          report_count: 0,
          suspicion_score: 0,
          duplicate_count: 0
        };

        await addDoc(collection(db, "users"), newUser);

        // update cluster after adding
        await updateCluster(email, device);

        alert("✅ User added!");
        await loadUsers();
      } catch (err) {
        console.error("addUser error:", err);
        alert("Error adding user: " + err.message);
      }
    });
  }

  // ---------- Login (all users with same email updated) ----------
  if (loginBtn) {
    loginBtn.addEventListener("click", async () => {
      const email = document.getElementById("loginEmail")?.value || "";
      const password = document.getElementById("loginPassword")?.value || "";
      if (!email || !password) return alert("Enter email & password.");

      try {
        await signInWithEmailAndPassword(auth, email, password);

        const querySnapshot = await getDocs(collection(db, "users"));
        let sameEmailUsers = [];

        querySnapshot.forEach((docSnap) => {
          const d = { id: docSnap.id, ...docSnap.data() };
          //searching...hashmap
          if (d.email === email) sameEmailUsers.push(d);
        });

        if (sameEmailUsers.length === 0) return alert("No Firestore record for this email.");

        // Batch update login_count for all users with same email
        const batch = writeBatch(db);
        sameEmailUsers.forEach((u) => {
          const newLoginCount = (u.login_count || 0) + 1;
          const ref = doc(db, "users", u.id);
          batch.update(ref, { login_count: newLoginCount });
        });
        await batch.commit();

        // Run cluster update for suspicion + duplicates
        const firstUser = sameEmailUsers[0];
        await updateCluster(firstUser.email, firstUser.device_id);

        alert("✅ Login successful (all same email updated)!");
        await loadUsers();
      } catch (err) {
        console.error("login error:", err);
        alert("Login failed: " + (err.message || err));
      }
    });
  }

  // ---------- Load Users ----------
  async function loadUsers() {
    try {
      const querySnapshot = await getDocs(collection(db, "users"));
      let users = [];
      querySnapshot.forEach((docSnap) => {
        users.push({ id: docSnap.id, ...docSnap.data() });
      });
     //sorting
      users.sort((a, b) => (b.suspicion_score || 0) - (a.suspicion_score || 0));

      // dashboard
      const totalUsers = users.length;
      const suspiciousCount = users.filter((u) => (u.suspicion_score || 0) >= 5).length;
      const safeCount = totalUsers - suspiciousCount;
      if (dashboardEl) {
        dashboardEl.innerHTML = `
          Total Users: ${totalUsers} |
          <span class="text-danger"> Suspicious: ${suspiciousCount}</span> |
          <span class="text-success"> Safe: ${safeCount}</span>
        `;
      }

      // chart
      if (userChartCanvas && typeof Chart !== "undefined") {
        const ctx = userChartCanvas.getContext("2d");
        if (userChart) userChart.destroy();
        userChart = new Chart(ctx, {
          type: "pie",
          data: {
            labels: ["Safe Users", "Suspicious Users"],
            datasets: [
              { data: [safeCount, suspiciousCount], backgroundColor: ["#28a745", "#dc3545"] }
            ]
          },
          options: { responsive: true, plugins: { legend: { position: "bottom" } } }
        });
      }

      // table with chronology: Name | Email | Device ID | Status | Action | Reports | Duplicates | Logins | Suspicion Score
      if (!userListEl) return;
      userListEl.innerHTML = "";
      users.forEach((user) => {
        const row = document.createElement("tr");
        row.innerHTML = `
          <td>${user.name || ""}</td>
          <td>${user.email || ""}</td>
          <td>${user.device_id || ""}</td>
          <td>
            ${(user.suspicion_score || 0) >= 5
              ? '<span class="badge bg-danger">Suspicious</span>'
              : '<span class="badge bg-success">Safe</span>'}
          </td>
          <td><button class="btn btn-sm btn-warning">Report</button></td>
          <td>${user.report_count || 0}</td>
          <td>${user.duplicate_count || 0}</td>
          <td>${user.login_count || 0}</td>
          <td>${user.suspicion_score || 0}</td>
        `;
        row.querySelector("button")?.addEventListener("click", () => reportUser(user.id));
        userListEl.appendChild(row);
      });
    } catch (err) {
      console.error("loadUsers error:", err);
      if (dashboardEl) dashboardEl.innerText = "Error loading users.";
    }
  }

  loadUsers();
});
