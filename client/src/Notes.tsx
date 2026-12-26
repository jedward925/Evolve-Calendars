import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import Placeholder from '@tiptap/extension-placeholder';
import { Link2, List, ListOrdered } from 'lucide-react';
import { FONTS, fontStack, SIZES } from './util.ts';

export default function Notes({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ code: false, codeBlock: false, horizontalRule: false, link: { openOnClick: false, defaultProtocol: 'https' } }), TextStyle, FontFamily, FontSize, Placeholder.configure({ placeholder: 'Details, links, what to bring' })],
    content: value,
    editorProps: { attributes: { 'aria-label': 'Notes', class: 'notes-text' } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  });
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), link: e.isActive('link'),
      font: String(e.getAttributes('textStyle').fontFamily ?? ''), size: String(e.getAttributes('textStyle').fontSize ?? ''),
    }),
  });
  const run = () => editor.chain().focus();
  const button = (on: boolean, label: string, act: () => void, face: React.ReactNode) => (
    <button type="button" className={on ? 'tog on' : 'tog'} aria-pressed={on} aria-label={label} title={label} onClick={act}>
      {face}
    </button>
  );
  const link = () => {
    if (s.link) return void run().extendMarkRange('link').unsetLink().run();
    const { from, to, empty } = editor.state.selection;
    const picked = editor.state.doc.textBetween(from, to);
    const box = document.getElementById('note-link') as HTMLInputElement;
    const raw = box.value.trim() || picked.trim();
    if (!/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(raw)) return void box.focus();
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    if (empty) run().insertContent([{ type: 'text', text: raw, marks: [{ type: 'link', attrs: { href } }] }, { type: 'text', text: ' ' }]).run();
    else run().setLink({ href }).run();
    box.value = '';
  };
  return (
    <div className="notes">
      <div className="stylebar">
        <select aria-label="Notes font" value={FONTS.find((f) => s.font.includes(f)) ?? ''} onChange={(e) => (e.target.value ? run().setFontFamily(fontStack(e.target.value)!).run() : run().unsetFontFamily().run())}>
          <option value="">Standard font</option>
          {FONTS.map((f) => (
            <option key={f} style={{ fontFamily: fontStack(f) }}>
              {f}
            </option>
          ))}
        </select>
        <select aria-label="Notes size" value={s.size.replace('px', '')} onChange={(e) => (e.target.value ? run().setFontSize(`${e.target.value}px`).run() : run().unsetFontSize().run())}>
          <option value="">Size</option>
          {SIZES.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        {button(s.bold, 'Bold', () => run().toggleBold().run(), <b>B</b>)}
        {button(s.italic, 'Italic', () => run().toggleItalic().run(), <i>I</i>)}
        {button(s.underline, 'Underline', () => run().toggleUnderline().run(), <u>U</u>)}
        {button(s.ul, 'Bulleted list', () => run().toggleBulletList().run(), <List size={16} />)}
        {button(s.ol, 'Numbered list', () => run().toggleOrderedList().run(), <ListOrdered size={16} />)}
        <span className="linkbox">
          <input
            id="note-link"
            aria-label="Link address"
            placeholder="Paste a link"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                link();
              }
            }}
          />
          {button(s.link, s.link ? 'Remove link' : 'Add link', link, <Link2 size={16} />)}
        </span>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
