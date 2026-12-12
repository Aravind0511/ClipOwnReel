/* ==========================================================================
   ClipOwn Music — Firebase Auth & Cloud Firestore Sync
   ========================================================================== */

(() => {
    'use strict';

    // Replace with your Firebase Web App config from Google Cloud / Firebase Console
    const DEFAULT_FIREBASE_CONFIG = {
        apiKey: 'AIzaSyC9pgeM_2EB1F4eosdyDiFZL2Szf3Q4Oso',
        authDomain: 'clipown.firebaseapp.com',
        projectId: 'clipown',
        appId: '1:687803673013:web:30133f1c2ecc084fd1d1fc',
    };

    const runtimeCfg = (window.__CLIPOWN_CONFIG__ && window.__CLIPOWN_CONFIG__.FIREBASE) || {};
    const firebaseConfig = {
        apiKey: runtimeCfg.apiKey || DEFAULT_FIREBASE_CONFIG.apiKey,
        authDomain: runtimeCfg.authDomain || DEFAULT_FIREBASE_CONFIG.authDomain,
        projectId: runtimeCfg.projectId || DEFAULT_FIREBASE_CONFIG.projectId,
        appId: runtimeCfg.appId || DEFAULT_FIREBASE_CONFIG.appId,
    };

    let auth = null;
    let db = null;
    let currentUser = null;
    let sdkModules = null;
    let authReady = false;

    function isConfigured() {
        return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
    }

    async function loadSdk() {
        if (sdkModules) return sdkModules;
        const [appMod, authMod, fsMod] = await Promise.all([
            import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
            import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
            import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js'),
        ]);
        sdkModules = { appMod, authMod, fsMod };
        return sdkModules;
    }

    async function init(onUserChanged) {
        if (!isConfigured()) {
            authReady = false;
            if (typeof onUserChanged === 'function') onUserChanged(null, { configured: false });
            return;
        }
        try {
            const { appMod, authMod, fsMod } = await loadSdk();
            const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
            auth = authMod.getAuth(app);
            db = fsMod.getFirestore(app);
            authReady = true;

            authMod.onAuthStateChanged(auth, (user) => {
                currentUser = user || null;
                if (typeof onUserChanged === 'function') {
                    onUserChanged(currentUser, { configured: true });
                }
            });
        } catch (err) {
            console.warn('[ClipOwnCloud] Firebase init failed:', err);
            if (typeof onUserChanged === 'function') onUserChanged(null, { configured: false, error: err });
        }
    }

    async function signInWithGoogle() {
        if (!authReady || !auth) throw new Error('Firebase is not configured yet.');
        const { authMod } = await loadSdk();
        const provider = new authMod.GoogleAuthProvider();
        return authMod.signInWithPopup(auth, provider);
    }

    async function signInWithEmail(email, password) {
        if (!authReady || !auth) throw new Error('Firebase is not configured yet.');
        const { authMod } = await loadSdk();
        return authMod.signInWithEmailAndPassword(auth, email, password);
    }

    async function signUpWithEmail(email, password, displayName) {
        if (!authReady || !auth) throw new Error('Firebase is not configured yet.');
        const { authMod } = await loadSdk();
        const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
        if (displayName && cred.user) {
            await authMod.updateProfile(cred.user, { displayName });
        }
        return cred;
    }

    async function signOutUser() {
        if (!authReady || !auth) return;
        const { authMod } = await loadSdk();
        return authMod.signOut(auth);
    }

    async function loadUserData(uid) {
        if (!authReady || !db || !uid) return null;
        const { fsMod } = await loadSdk();
        const [profileSnap, libSnap] = await Promise.all([
            fsMod.getDoc(fsMod.doc(db, 'users', uid)),
            fsMod.getDoc(fsMod.doc(db, 'users', uid, 'data', 'library')),
        ]);
        return {
            profile: profileSnap.exists() ? profileSnap.data() : {},
            library: libSnap.exists() ? libSnap.data() : {},
        };
    }

    async function saveUserPrefs(uid, prefs) {
        if (!authReady || !db || !uid) return;
        const { fsMod } = await loadSdk();
        await fsMod.setDoc(
            fsMod.doc(db, 'users', uid),
            { ...prefs, updatedAt: Date.now() },
            { merge: true }
        );
    }

    async function saveUserLibrary(uid, payload) {
        if (!authReady || !db || !uid) return;
        const { fsMod } = await loadSdk();
        await fsMod.setDoc(
            fsMod.doc(db, 'users', uid, 'data', 'library'),
            { ...payload, updatedAt: Date.now() },
            { merge: true }
        );
    }

    window.ClipOwnCloud = {
        isConfigured,
        init,
        getUser: () => currentUser,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signOutUser,
        loadUserData,
        saveUserPrefs,
        saveUserLibrary,
    };
})();
