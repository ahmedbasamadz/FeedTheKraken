---
name: ftk-verify
description: "Check a finished change to the game and close it with an honest receipt. Use when the owner asks to verify, test, review or close work on FeedTheKraken, for example «افحص التعديل», «تأكد إنه ما خرب شيء» or «قفّل الشغل»."
---

# Verify and close

This skill only checks and reports. It gives no permission to play full games, change files, commit, push or deploy: each needs the owner's yes for this task. "Close" means the receipt below, not a commit, merge or release.

## 1. Fix the frame
- What was asked, and what counts as done for the player.
- The commit before and after. If files changed after the last check, that check no longer counts.
- The number of full games the owner allowed. No number means zero.

## 2. Cases first
Write the acceptance cases before running anything. For more than a small edit, ask `ftk-qa` for them from the requirement. If rules, server state or secrets are involved, ask `ftk-game-engineer` what must stay true.

## 3. Run
The main session runs the commands on a separate copy with invented data. Read each script first: `npm test` plays up to 210 full games. Show the new check failing on the old version where that is possible. Keep the first failure with its output, also when a later run is green.

## 4. Independent review
For every change in `server/` or in who can see what, and for changes across several files: a fresh `ftk-reviewer` gets the request, both versions as folders, the full diff and the raw output. Report what it found. Correct only if changes are approved for this task, then run the affected checks again and let it recheck. If no reviewer can run, write "not independently reviewed" and do not call the change ready.

## 5. Results
- PASS: the case ran on this commit and did what was expected
- FAIL: it ran and did not
- BLOCKED: something prevents running it, name it
- NOT TESTED: never reached
- AMBIGUOUS: no decision says what is right
- HARNESS FAULT: the test itself is wrong, with proof
- N/A: does not apply, with the reason

Reading code is never PASS. An emulator is not a real phone.

## 6. Receipt for the owner
Short, in simple Saudi Arabic:
- وش تغيّر للاعبين
- النسخة اللي انفحصت
- جدول: الحالة والنتيجة
- أول فشل ووش صار له
- المراجعة المستقلة: من سوّاها ووش لقت، أو «ما صارت»
- كم لعبة كاملة استُخدمت من كم
- وش ما انفحص، والمخاطر الباقية
- وين الشغل الآن: محلي، أو على GitHub، أو منشور
- الخطوة الجاية اللي تحتاج موافقة
