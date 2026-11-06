import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';

interface AccordionProps {
  question: string;
  answer: string;
  isOpen: boolean;
  onToggle: () => void;
  id: string;
}

export function Accordion({ question, answer, isOpen, onToggle, id }: AccordionProps) {
  const contentId = `accordion-content-${id}`;
  const headerId = `accordion-header-${id}`;

  return (
    <div className="border-b border-brand-light/50 last:border-b-0">
      <h3>
        <button
          type="button"
          id={headerId}
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={onToggle}
          className="w-full py-6 flex items-center justify-between text-left focus:outline-none focus-visible:outline-2 focus-visible:outline-brand-dark rounded-sm group transition-colors"
        >
          <span className="text-lg font-semibold text-brand-dark group-hover:text-brand-dark transition-colors">
            {question}
          </span>
          <ChevronDown 
            className={`w-5 h-5 text-text-secondary shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180 text-brand-dark' : 'group-hover:text-brand-dark'}`}
            strokeWidth={2}
          />
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={contentId}
            role="region"
            aria-labelledby={headerId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="pb-6 text-text-secondary leading-relaxed pr-8">
              {answer}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
