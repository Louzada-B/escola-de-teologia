import { describe, expect, it } from "vitest";
import { closest, toQuestion, toQuiz, validate, type Lookups } from "@/lib/importSheets";

const lk: Lookups = {
  modules: [{ id: "m1", title: "Escatologia" }],
  lessons: [{ id: "l1", title: "A esperança cristã", module_id: "m1", scheduled_date: "2026-12-10", end_time: "21:30" }],
  quizzes: [
    { id: "q1", title: "A doutrina da justificação", answered: false, questions: 2 },
    { id: "q2", title: "Respondido", answered: true, questions: 3 },
  ],
};

describe("importSheets", () => {
  it("sugere o módulo parecido", () => {
    const r = validate("aulas", { title: "Morte", module: "Escatalogia" }, lk, []);
    expect(r.fix).toEqual({ col: "module", value: "Escatologia", label: "Usar “Escatologia”" });
  });

  it("aponta dia que não existe e sugere o último do mês", () => {
    const r = validate("aulas", { title: "X", module: "Escatologia", date: "31/11/2026" }, lk, []);
    expect(r.error).toContain("novembro tem 30 dias");
    expect(r.fix?.value).toBe("30/11/2026");
  });

  it("recusa tipo de aula desconhecido", () => {
    const r = validate("aulas", { title: "X", module: "Escatologia", type: "encerramento" }, lk, []);
    expect(r.error).toContain("não existe");
  });

  it("acha o questionário sem acento e bloqueia o que já tem respostas", () => {
    expect(closest("A doutrina da justificaçao", lk.quizzes.map((q) => q.title))).toBe("A doutrina da justificação");
    expect(validate("perguntas", { quiz: "Respondido", question: "?", type: "dissertativa" }, lk, []).error).toContain("já tem respostas");
  });

  it("objetiva: letra ou número a partir de 0", () => {
    const a = toQuestion({ question: "P", type: "objetiva", options: "a;b;c", correct: "B" }, "q1", 2);
    expect(a.correct_option).toBe(1);
    expect(validate("perguntas", { quiz: "A doutrina da justificação", question: "P", type: "objetiva", options: "a;b;c;d", correct: "5" }, lk, []).error).toContain("0 a 3");
  });

  it("verdadeiro ou falso grava no formato que o submit_quiz corrige", () => {
    const q = toQuestion({ question: "P", type: "verdadeiro_falso", options: "um;dois;três", correct: "V;F;V" }, "q1", 0);
    expect(JSON.parse(q.expected_text!)).toEqual({ "0": "verdadeiro", "1": "falso", "2": "verdadeiro" });
    const legado = toQuestion({ question: "P", type: "verdadeiro_falso", options: "um;dois", correct: "1" }, "q1", 0);
    expect(JSON.parse(legado.expected_text!)).toEqual({ "0": "falso", "1": "verdadeiro" });
  });

  it("ligar colunas aceita esquerda = direita", () => {
    const q = toQuestion({ question: "P", type: "ligar_colunas", options: "Graça = favor; Fé = confiança" }, "q1", 0);
    expect(q.options).toEqual([
      { left: "Graça", right: "favor" },
      { left: "Fé", right: "confiança" },
    ]);
  });

  it("questionário ligado à aula abre no fim dela e fecha 6 dias depois", () => {
    const q = toQuiz({ title: "Q", lesson: "A esperança cristã" }, lk, "u");
    expect(q.available_from).toBe("2026-12-10T21:30:00-03:00");
    expect(q.available_until).toBe("2026-12-16T23:59:00-03:00");
  });
});
