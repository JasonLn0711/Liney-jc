import { expect, test } from "bun:test";
import ts from "typescript";
import { translateChatEvent, translateDisplayText, translateText } from "../src/lib/i18n";

test("desktop and engine Thai literals have English translations", async () => {
  const missing = new Set<string>();
  const files = new Bun.Glob("{src,engine}/**/*.{ts,tsx}");
  for await (const path of files.scan(".")) {
    if (/\/(__tests__|marketing|data|fixtures|node_modules)\/|\.test\.|\/i18n\.tsx$/.test(path)) continue;
    const text = await Bun.file(path).text();
    if (!/[ก-๛]/.test(text)) continue;
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      // The updater supplies English inline through tr(zh, en, th) or the sign-in language switch.
      if (path === "src/App.tsx" && ts.isCallExpression(node) && node.expression.getText(file) === "tr"
        && node.arguments.length === 3 && node.arguments.every(ts.isStringLiteral)) {
        expect(node.arguments[1].text).toMatch(/[a-z]/i);
        expect(node.arguments[1].text).not.toMatch(/[ก-๛一-龥]/);
        return;
      }
      if (path === "src/App.tsx" && ts.isConditionalExpression(node) && node.condition.getText(file) === 'language==="th"'
        && ts.isStringLiteral(node.whenTrue) && ts.isStringLiteral(node.whenFalse) && /[ก-๛]/.test(node.whenTrue.text)) {
        expect(node.whenFalse.text).toMatch(/[a-z]/i);
        expect(node.whenFalse.text).not.toMatch(/[ก-๛一-龥]/);
        return;
      }
      if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
        const key = node.text.trim();
        if (/[ก-๛]/.test(key) && !/^(UPDATE |SELECT )/.test(key)
          && !["ไทย", "ต้องเชื่อมบัญชี LINE ใหม่", "ต้องซิงก์คีย์ E2EE"].includes(key)
          && /[ก-๛一-龥]/.test(translateText("en", key))) missing.add(path + ": " + key);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  expect([...missing]).toEqual([]);
});

test("English status, error and chat activity preserve dynamic values", () => {
  expect(translateDisplayText("en", "เพื่อน · LINE")).toBe("Friend · LINE");
  expect(translateDisplayText("en", "LINE ปิดกั้นคำขอชั่วคราว (ใช้บ่อยเกินไป) รออีกประมาณ 3 นาทีแล้วลองใหม่")).toContain("3 min");
  expect(translateChatEvent("en", "คุณ เพิ่ม สมชาย เข้ากลุ่ม")).toBe("You added สมชาย to the group");
  expect(translateChatEvent("en", "Sam ลบ Alex ออกจากกลุ่ม")).toBe("Sam removed Alex from the group");
  expect(translateChatEvent("en", "Sam เข้าร่วมกลุ่ม")).toBe("Sam joined the group");
  expect(translateChatEvent("en", "Sam ออกจากกลุ่ม")).toBe("Sam left the group");
  expect(translateChatEvent("en", "Sam เปลี่ยนรูปกลุ่ม")).toBe("Sam changed the group photo");
  expect(translateChatEvent("en", "Sam เปลี่ยนชื่อกลุ่มเป็น “กลุ่ม”")).toBe("Sam changed the group name to “กลุ่ม”");
  expect(translateChatEvent("en", "กิจกรรมในแชต: คุณ · Alex")).toBe("Chat activity: You · Alex");
  expect(translateChatEvent("th", "Sam เข้าร่วมกลุ่ม")).toBe("Sam เข้าร่วมกลุ่ม");
});

test("Traditional Chinese localizes generated room events, keeping member names",()=>{
  for(const [input,expected] of [
    ["Sam เข้าร่วมกลุ่ม","Sam 加入群組"],["Sam ออกจากกลุ่ม","Sam 離開群組"],
    ["คุณ เพิ่ม สมชาย เข้ากลุ่ม","您 將 สมชาย 加入群組"],
    ["Sam ลบ Alex ออกจากกลุ่ม","Sam 將 Alex 移出群組"],
    ["Sam เปลี่ยนรูปกลุ่ม","Sam 更換了群組圖片"],
    ["Sam เปลี่ยนชื่อกลุ่มเป็น “live”","Sam 將群組名稱改為「live」"],
    ["กิจกรรมในแชต: คุณ · Alex","聊天室動態 · 您 · Alex"]
  ])expect(translateChatEvent("zh-TW",input)).toBe(expected);
});
