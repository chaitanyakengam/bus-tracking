import test from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_DRIVER_PASSWORD,
    createDriverRegistrar
} from "../lib/driver-invite.js";

const primaryAuth = { currentUser: { uid: "inviter-uid" } };
const db = {};
const firebaseConfig = { projectId: "test-project" };

function codedError(message, code) {
    return Object.assign(new Error(message), { code });
}

function fakeFirebase(overrides = {}) {
    const calls = {
        initializeApp: [],
        getAuth: [],
        createUser: [],
        signIn: [],
        set: [],
        ref: [],
        deleteApp: []
    };

    const firebase = {
        initializeApp(config, name) {
            calls.initializeApp.push({ config, name });
            return { name };
        },
        getAuth(app) {
            calls.getAuth.push(app);
            return { app };
        },
        async createUserWithEmailAndPassword(auth, email, password) {
            calls.createUser.push({ auth, email, password });

            if (overrides.createError) throw overrides.createError;

            return { user: { uid: "new-uid" } };
        },
        async signInWithEmailAndPassword(auth, email, password) {
            calls.signIn.push({ auth, email, password });

            if (overrides.signInError) throw overrides.signInError;

            return { user: { uid: "existing-uid" } };
        },
        ref(database, path) {
            calls.ref.push({ database, path });
            return { path };
        },
        async set(target, value) {
            calls.set.push({ target, value });

            if (overrides.setError) throw overrides.setError;
        },
        async deleteApp(app) {
            calls.deleteApp.push(app);

            if (overrides.deleteError) throw overrides.deleteError;
        }
    };

    return { firebase, calls };
}

function registrar(firebase, overrides = {}) {
    return createDriverRegistrar({
        firebase,
        db,
        primaryAuth,
        firebaseConfig,
        now: () => 1,
        random: () => 0.25,
        ...overrides
    });
}

test("invite creates a login and records the email for that UID", async () => {
    const { firebase, calls } = fakeFirebase();
    const register = registrar(firebase);

    const result = await register("newdriver@college.edu");

    assert.equal(DEFAULT_DRIVER_PASSWORD, "driver");
    assert.equal(result.uid, "new-uid");
    assert.equal(calls.createUser.length, 1);
    assert.equal(calls.createUser[0].email, "newdriver@college.edu");
    assert.equal(calls.createUser[0].password, "driver");
    assert.equal(calls.ref.length, 1);
    assert.equal(calls.ref[0].path, "drivers/new-uid/email");
    assert.equal(calls.set.length, 1);
    assert.equal(calls.set[0].value, "newdriver@college.edu");
    assert.equal(calls.deleteApp.length, 1);
});

test("an existing account is reused through the temporary password", async () => {
    const { firebase, calls } = fakeFirebase({
        createError: codedError("exists", "auth/email-already-in-use")
    });
    const register = registrar(firebase);

    const result = await register("newdriver@college.edu");

    assert.equal(result.uid, "existing-uid");
    assert.equal(calls.signIn.length, 1);
    assert.equal(calls.signIn[0].password, "driver");
    assert.equal(calls.ref[0].path, "drivers/existing-uid/email");
    assert.equal(calls.set[0].value, "newdriver@college.edu");
    assert.equal(calls.deleteApp.length, 1);
});

test("an existing account with another password is not overwritten", async () => {
    const { firebase, calls } = fakeFirebase({
        createError: codedError("exists", "auth/email-already-in-use"),
        signInError: codedError("bad password", "auth/wrong-password")
    });
    const register = registrar(firebase);

    await assert.rejects(register("newdriver@college.edu"), (error) => {
        assert.equal(error.code, "invite/account-exists");
        return true;
    });

    assert.equal(calls.set.length, 0);
    assert.equal(calls.deleteApp.length, 1);
});

test("invite requires the inviter to be signed in", async () => {
    const { firebase, calls } = fakeFirebase();
    const register = registrar(firebase, {
        primaryAuth: { currentUser: null }
    });

    await assert.rejects(register("newdriver@college.edu"), (error) => {
        assert.equal(error.code, "invite/not-signed-in");
        return true;
    });

    assert.equal(calls.initializeApp.length, 0);
    assert.equal(calls.createUser.length, 0);
});

test("a blocked database write still cleans up the secondary app", async () => {
    const { firebase, calls } = fakeFirebase({
        setError: codedError("denied", "PERMISSION_DENIED")
    });
    const register = registrar(firebase);

    await assert.rejects(register("newdriver@college.edu"), (error) => {
        assert.equal(error.code, "PERMISSION_DENIED");
        return true;
    });

    assert.equal(calls.set.length, 1);
    assert.equal(calls.deleteApp.length, 1);
});

test("cleanup failure does not fail a successful registration", async () => {
    const { firebase } = fakeFirebase({
        deleteError: new Error("cleanup failed")
    });
    const register = registrar(firebase);

    const result = await register("newdriver@college.edu");

    assert.equal(result.uid, "new-uid");
});
