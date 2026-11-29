import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtmlText,
  fieldValueToEditorHtml,
  paragraphsToEditorHtml,
  sanitizeInlineRichTextHtml,
  sanitizeRichTextHtml,
  stripRichTextToPlainText,
} from './richText';

test('escapeHtmlText does not convert double quotes into &quot;', () => {
  assert.equal(escapeHtmlText('He said "Koppa News"'), 'He said "Koppa News"');
  assert.equal(escapeHtmlText('5 < 10 & 20 > 3'), '5 &lt; 10 &amp; 20 &gt; 3');
});

test('sanitizeRichTextHtml and sanitizeInlineRichTextHtml stay idempotent across repeated saves with quotes', () => {
  const original = 'ಕೊಪ್ಪದಲ್ಲಿ "ಅದ್ದೂರಿ ಕಾರ್ಯಕ್ರಮ" & ವಿಶೇಷ ವರದಿ';
  let current = original;

  for (let i = 0; i < 6; i++) {
    current = sanitizeInlineRichTextHtml(current, false);
    assert.equal(
      current.includes('quot;'),
      false,
      `Iteration ${i + 1} introduced quot entity: ${current}`
    );
  }

  assert.equal(current, 'ಕೊಪ್ಪದಲ್ಲಿ "ಅದ್ದೂರಿ ಕಾರ್ಯಕ್ರಮ" &amp; ವಿಶೇಷ ವರದಿ');
  assert.equal(
    stripRichTextToPlainText(current),
    'ಕೊಪ್ಪದಲ್ಲಿ "ಅದ್ದೂರಿ ಕಾರ್ಯಕ್ರಮ" & ವಿಶೇಷ ವರದಿ'
  );
});

test('already-corrupted &quot; and &amp;quot; lines heal automatically on load, save, and render', () => {
  const corruptedLines = [
    'ಕೊಪ್ಪ: &quot;ಮೊದಲ ಸಾಲು&quot;',
    '&amp;quot;ಎರಡನೇ ಸಾಲು&amp;quot;',
    '&amp;amp;quot;ಮೂರನೇ ಸಾಲು&amp;amp;quot;',
    'A &amp;amp; B',
  ];

  const editorHtml = paragraphsToEditorHtml(corruptedLines);
  assert.equal(editorHtml.includes('quot;'), false);
  assert.equal(editorHtml.includes('&amp;amp;'), false);
  assert.equal(
    editorHtml,
    '<p>ಕೊಪ್ಪ: "ಮೊದಲ ಸಾಲು"</p><p>"ಎರಡನೇ ಸಾಲು"</p><p>"ಮೂರನೇ ಸಾಲು"</p><p>A &amp; B</p>'
  );

  for (const line of corruptedLines) {
    const rendered = sanitizeRichTextHtml(line);
    assert.equal(rendered.includes('quot;'), false);
    const plain = stripRichTextToPlainText(line);
    assert.equal(plain.includes('quot;'), false);
  }

  assert.equal(
    fieldValueToEditorHtml('&amp;quot;ಶೀರ್ಷಿಕೆ&amp;quot;'),
    '"ಶೀರ್ಷಿಕೆ"'
  );
});

test('XSS tags and escaped script tags remain safely neutralized', () => {
  assert.equal(
    sanitizeRichTextHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert("xss")&lt;/script&gt;'
  );
  assert.equal(
    sanitizeRichTextHtml('&lt;script&gt;alert(1)&lt;/script&gt;'),
    '&lt;script&gt;alert(1)&lt;/script&gt;'
  );
});
