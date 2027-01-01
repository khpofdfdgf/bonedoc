import { Fragment, useMemo } from 'react';
import { parseAiMarkdown } from './markdown.js';

function Inline({ nodes }) {
  return nodes.map((node, i) => {
    if (node.type === 'text') return <Fragment key={i}>{node.text}</Fragment>;
    if (node.type === 'br') return <br key={i} />;
    if (node.type === 'code') return <code key={i}>{node.text}</code>;
    if (node.type === 'strong') return <strong key={i}><Inline nodes={node.children} /></strong>;
    if (node.type === 'em') return <em key={i}><Inline nodes={node.children} /></em>;
    if (node.type === 'strongEm') return <strong key={i}><em><Inline nodes={node.children} /></em></strong>;
    if (node.type === 'del') return <del key={i}><Inline nodes={node.children} /></del>;
    if (node.type === 'link' && node.href) {
      return (
        <a key={i} href={node.href} target="_blank" rel="noopener noreferrer">
          <Inline nodes={node.children} />
        </a>
      );
    }
    if (node.type === 'link') return <Fragment key={i}><Inline nodes={node.children} /></Fragment>;
    return null;
  });
}

function Block({ block }) {
  if (block.type === 'paragraph') return <p><Inline nodes={block.children} /></p>;
  if (block.type === 'heading') {
    const Tag = `h${block.level}`;
    return <Tag><Inline nodes={block.children} /></Tag>;
  }
  if (block.type === 'rule') return <hr />;
  if (block.type === 'quote') {
    return <blockquote>{block.blocks.map((child, i) => <Block key={i} block={child} />)}</blockquote>;
  }
  if (block.type === 'code') {
    const lang = /^[\w-]+$/.test(block.lang) ? block.lang : '';
    return (
      <pre>
        <code className={lang ? `language-${lang}` : undefined}>{block.text}</code>
      </pre>
    );
  }
  if (block.type === 'list') {
    const Tag = block.ordered ? 'ol' : 'ul';
    return (
      <Tag start={block.ordered && block.start > 1 ? block.start : undefined}>
        {block.items.map((item, i) => (
          <li key={i}>{item.map((child, j) => <Block key={j} block={child} />)}</li>
        ))}
      </Tag>
    );
  }
  return null;
}

export function AiMarkdown({ text }) {
  const blocks = useMemo(() => parseAiMarkdown(text), [text]);
  return <div className="ai2-md">{blocks.map((block, i) => <Block key={i} block={block} />)}</div>;
}

export default AiMarkdown;
