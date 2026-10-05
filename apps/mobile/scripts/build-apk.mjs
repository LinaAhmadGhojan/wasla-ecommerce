// Builds the Android APK:   node scripts/build-apk.mjs [debug|release]
//   CAPACITOR_SERVER_URL=https://your-domain   (default http://10.0.2.2:3030 → emulator talking to your dev PC)
// Needs: Android SDK (ANDROID_HOME or %LOCALAPPDATA%/Android/Sdk) and a JDK 17 (Android Studio's bundled JBR is auto-detected).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const mode = process.argv[2] === "release" ? "Release" : "Debug";
const isWin = process.platform === "win32";
const sdk = process.env.ANDROID_HOME || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Android", "Sdk")) || path.join(process.env.HOME || "", "Android", "Sdk");
const jdkCandidates = [process.env.JAVA_HOME, "C:/Program Files/Android/Android Studio/jbr", "/Applications/Android Studio.app/Contents/jbr/Contents/Home"].filter(Boolean);
const jdk = jdkCandidates.find((p) => fs.existsSync(path.join(p, "bin", isWin ? "java.exe" : "java")));
if (!fs.existsSync(sdk)) throw new Error(`Android SDK not found at ${sdk} — set ANDROID_HOME`);
if (!jdk) throw new Error("JDK 17 not found — set JAVA_HOME");

const env = { ...process.env, ANDROID_HOME: sdk, JAVA_HOME: jdk };
const run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, env, stdio: "inherit", shell: isWin }); if (r.status !== 0) process.exit(r.status ?? 1); };

fs.writeFileSync("android/local.properties", `sdk.dir=${sdk.replace(/\\/g, "/")}\n`);
run("npx", ["cap", "sync", "android"], process.cwd());
const gradle = path.resolve("android", isWin ? "gradlew.bat" : "gradlew");
run(`"${gradle}"`, [`assemble${mode}`, "--no-daemon"], path.resolve("android"));

const dir = path.resolve(`android/app/build/outputs/apk/${mode.toLowerCase()}`);
const apk = fs.readdirSync(dir).find((f) => f.endsWith(".apk"));
const dest = path.resolve(`wasla-${mode.toLowerCase()}.apk`);
fs.copyFileSync(path.join(dir, apk), dest);
console.log(`\n✔ ${dest}  (${(fs.statSync(dest).size / 1024 / 1024).toFixed(1)} MB)`);
