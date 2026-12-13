import test from "node:test";
import assert from "node:assert/strict";

import {
    createFavorites,
    FAVORITES_KEY
} from "../lib/favorites.js";

function createStorage() {
    const map = new Map();

    return {
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        }
    };
}

test("favorites start empty and toggle on and off", () => {
    const favorites = createFavorites(createStorage());

    assert.deepEqual(favorites.list(), []);
    assert.equal(favorites.has("100"), false);

    assert.deepEqual(favorites.toggle("100"), ["100"]);
    assert.equal(favorites.has("100"), true);

    assert.deepEqual(favorites.toggle("100"), []);
    assert.equal(favorites.has("100"), false);
});

test("favorites survive a new instance", () => {
    const storage = createStorage();
    const first = createFavorites(storage);

    first.toggle("100");
    first.toggle("105");

    const second = createFavorites(storage);

    assert.deepEqual(second.list(), ["100", "105"]);
});

test("favorites clean invalid and duplicate stored values", () => {
    const storage = createStorage();

    storage.setItem(
        FAVORITES_KEY,
        JSON.stringify(["100", "100", 42, null, " 105 ", ""])
    );

    assert.deepEqual(
        createFavorites(storage).list(),
        ["100", "105"]
    );
});

test("corrupt JSON is ignored safely", () => {
    const storage = createStorage();

    storage.setItem(FAVORITES_KEY, "{not valid json");

    const favorites = createFavorites(storage);

    assert.deepEqual(favorites.list(), []);
    assert.deepEqual(favorites.toggle("100"), ["100"]);
});

test("blocked storage falls back to memory", () => {
    const storage = {
        getItem() {
            throw new Error("blocked");
        },
        setItem() {
            throw new Error("blocked");
        }
    };

    const favorites = createFavorites(storage);

    assert.deepEqual(favorites.toggle("100"), ["100"]);
    assert.deepEqual(favorites.list(), ["100"]);
    assert.deepEqual(favorites.toggle("100"), []);
});

test("missing storage still works in memory", () => {
    const favorites = createFavorites(null);

    assert.deepEqual(favorites.toggle("105"), ["105"]);
    assert.deepEqual(favorites.list(), ["105"]);
});

test("clear removes every favorite", () => {
    const favorites = createFavorites(createStorage());

    favorites.toggle("100");
    favorites.toggle("105");

    assert.deepEqual(favorites.clear(), []);
});
