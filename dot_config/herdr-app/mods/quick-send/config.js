// Настройки Quick send. Правьте и сохраняйте — мод перезагрузится сам.
// Кнопки строятся автоматически: скиллы из ~/.agents/skills/<prefix>*/SKILL.md,
// у которых в frontmatter стоит disable-model-invocation: true (их модель сама не вызывает).
export default {
  // Какие скиллы показывать.
  prefix: "tmfv-",
  // Порядок ряда — конвейер по группам, между группами разделитель. Внутри группы — слева направо.
  // Скиллы, которых тут нет, встают после последней группы по алфавиту (свой отдельный «остальные» не нужен — просто своя группа).
  order: [
    ["tmfv-grill-with-docs", "tmfv-to-spec", "tmfv-to-tickets", "tmfv-validate-spec"],
    ["tmfv-implement", "tmfv-implement-spec"],
    ["tmfv-review-fix-loop", "tmfv-ocr-review-fix-loop", "tmfv-deslop"],
    ["tmfv-pr", "tmfv-qa-guide", "tmfv-retro"],
    ["tmfv-handoff"],
  ],
  // Короткие подписи для длинных имён. Без записи — имя скилла без префикса: «To spec», «Deslop».
  labels: {
    "tmfv-implement-spec": "Impl-spec",
    "tmfv-review-fix-loop": "Fix loop",
    "tmfv-ocr-review-fix-loop": "OCR loop",
    "tmfv-grill-with-docs": "Grill+docs",
  },
};
