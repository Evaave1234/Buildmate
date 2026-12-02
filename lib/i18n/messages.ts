/**
 * Translates the dynamic English messages produced by invoice checks and project matching
 * (lib/invoice/normalize.ts). Unknown messages are returned unchanged.
 */
import type { Lang } from "./index.ts";

const RULES: [RegExp, string][] = [
  [/^Only a total was found; GST was calculated at (\d+)%\. Please check\.$/, "只找到了总额；GST 按 $1% 计算，请核对。"],
  [/^No GST or total was found; GST was calculated\. Please check\.$/, "未找到 GST 或总额；GST 为计算所得，请核对。"],
  [/^Subtotal \(([\d.\-]+)\) \+ GST \(([\d.\-]+)\) doesn't equal the total \(([\d.\-]+)\)\.$/, "小计（$1）+ GST（$2）不等于总额（$3）。"],
  [/^GST is ([\d.\-]+)% of the subtotal, not the usual 15%\.$/, "GST 为小计的 $1%，而不是通常的 15%。"],
  [/^Line items add up to ([\d.\-]+), but the total is ([\d.\-]+)\.$/, "明细合计为 $1，但总额为 $2。"],
  [/^Line items add up to ([\d.\-]+), but the subtotal is ([\d.\-]+)\.$/, "明细合计为 $1，但小计为 $2。"],
  [/^Amount due on the invoice \(([\d.\-]+)\) doesn't match total minus amount paid \(([\d.\-]+)\)\.$/, "发票上的应付金额（$1）与总额减已付金额（$2）不一致。"],
  [/^Due date calculated from payment terms "(.*)"\.$/, "到期日根据付款条款“$1”计算得出。"],
  [/^Invoice date not found\.$/, "未找到发票日期。"],
  [/^Due date is before the invoice date\.$/, "到期日早于发票日期。"],
  [/^Supplier name not found\.$/, "未找到供应商名称。"],
  [/^Invoice number not found\.$/, "未找到发票编号。"],
  [/^This looks like a (.*), not an invoice\.$/, "这看起来是 $1，而不是发票。"],
  [/^Currency on the document is (.*)\.$/, "文件上的币种为 $1。"],
  [/^Matched "(.*)" from the project details printed on the invoice\.$/, "已根据发票上印的项目信息匹配到“$1”。"],
  [/^The invoice looks like "(.*)", but the AI suggested a different project — please confirm\.$/, "发票看起来属于“$1”，但 AI 建议了另一个项目，请确认。"],
  [/^Uploaded from the "(.*)" project page\.$/, "从“$1”项目页面上传。"],
  [/^Possibly "(.*)" — please confirm the project\.$/, "可能是“$1”，请确认项目。"],
  [/^The AI thinks this may be "(.*)" — please confirm\.$/, "AI 认为可能是“$1”，请确认。"],
  [/^No project is mentioned and this looks like a general business cost, so it's suggested as a company expense\.$/, "发票未提到项目，看起来是一般经营费用，因此建议记为公司费用。"],
  [/^The invoice mentions "(.*)", which doesn't match any of your projects\. Choose a project or mark it as a company expense\.$/, "发票提到“$1”，与您的项目都不匹配。请选择项目，或标记为公司费用。"],
  [/^The AI couldn't identify a project\. Choose a project or mark it as a company expense\.$/, "AI 无法识别项目。请选择项目，或标记为公司费用。"],
  [/^Matched "(.*)" from the address\/reference in the document\.$/, "已根据文件中的地址/编号匹配到“$1”。"],
  [/^Matched by the AI — please check\.$/, "由 AI 匹配——请核对。"],
  [/^Uploaded from this project's page\.$/, "从此项目页面上传。"],
  [/^Supplier name is required\.$/, "必须填写供应商名称。"],
  [/^Subtotal \+ GST = ([\d.\-]+), but total is ([\d.\-]+)\.$/, "小计 + GST = $1，但总额为 $2。"],
  [/^Line items add up to ([\d.\-]+), which matches neither the subtotal nor the total\.$/, "明细合计为 $1，与小计和总额都不一致。"],
  [/^GST is ([\d.\-]+)% of the subtotal \(expected 15%\)\.$/, "GST 为小计的 $1%（应为 15%）。"],
  [/^Amount already paid is more than the total\.$/, "已付金额超过了总额。"],
];

export function translateMessage(lang: Lang, msg: string): string {
  if (lang !== "zh") return msg;
  for (const [re, zh] of RULES) if (re.test(msg)) return msg.replace(re, zh);
  return msg;
}
