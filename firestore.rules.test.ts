import fs from 'node:fs';
import assert from 'node:assert/strict';

// Phase 0 Security Specification Verification Harness for firestore.rules
const rules = fs.readFileSync('firestore.rules', 'utf8');

assert.ok(rules.includes("rules_version = '2';"), 'Must use rules_version 2');
assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'), 'Must have default-deny catch-all');
assert.ok(rules.includes('request.auth.token.email_verified == true'), 'Must enforce email_verified');
assert.ok(!rules.includes('allow list: if isSignedIn();'), 'Must never delegate list filtering to client');
assert.ok(rules.includes('isValidCreatorProfile(incoming())'), 'Must validate CreatorProfile on writes');
assert.ok(rules.includes('isValidResonancePost(incoming())'), 'Must validate ResonancePost on writes');
assert.ok(rules.includes('isValidSolutionStep(incoming(), postId)'), 'Must validate SolutionStep on writes');
assert.ok(rules.includes('isValidResonanceLink(incoming())'), 'Must validate ResonanceLink on writes');

console.log('firestore.rules structural security assertions passed');
