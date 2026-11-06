import { useState } from 'react';

import { PageHero } from '../../components/ui/PageHero';
import bgPlaceholder from '../../assets/images/contact/contact-bg-placeholder.svg';

export default function ContactPage() {
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Frontend only demonstration
    setSubmitted(true);
  };

  return (
    <div className="bg-brand-surface min-h-screen pb-24">
      <PageHero
        title="Get in Touch"
        description="Speak with our engineering team to discuss how GoodEnough Energy can optimize your site's energy infrastructure."
        bgImage={bgPlaceholder}
        badge="Contact Us"
      />

      <section className="py-24 max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white p-10 rounded-3xl border border-brand-light/50 shadow-sm">
          {submitted ? (
            <div className="text-center py-12">
              <div className="w-16 h-16 bg-surface-subtle text-brand-dark rounded-full flex items-center justify-center mx-auto mb-6">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h2 className="text-3xl font-bold text-brand-dark mb-4">Message Received</h2>
              <p className="text-lg text-text-secondary mb-8">Thank you for contacting GoodEnough Energy. A member of our team will be in touch shortly.</p>
              <button 
                onClick={() => setSubmitted(false)}
                className="px-6 py-3 bg-brand-dark hover:bg-brand-dark/90 text-brand-white font-semibold rounded-lg shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand-dark"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                <div>
                  <label htmlFor="name" className="block text-sm font-medium text-brand-dark mb-2">Full Name</label>
                  <input type="text" id="name" required className="w-full px-4 py-3 rounded-lg border border-border-control focus:ring-2 focus:ring-brand-dark focus:border-brand-dark outline-none transition-all bg-white" placeholder="Jane Doe" />
                </div>
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-brand-dark mb-2">Email Address</label>
                  <input type="email" id="email" required className="w-full px-4 py-3 rounded-lg border border-border-control focus:ring-2 focus:ring-brand-dark focus:border-brand-dark outline-none transition-all bg-white" placeholder="jane@company.com" />
                </div>
              </div>
              <div>
                <label htmlFor="company" className="block text-sm font-medium text-brand-dark mb-2">Company Name</label>
                <input type="text" id="company" className="w-full px-4 py-3 rounded-lg border border-border-control focus:ring-2 focus:ring-brand-dark focus:border-brand-dark outline-none transition-all bg-white" placeholder="Your Company Ltd." />
              </div>
              <div>
                <label htmlFor="message" className="block text-sm font-medium text-brand-dark mb-2">How can we help?</label>
                <textarea id="message" required rows={5} className="w-full px-4 py-3 rounded-lg border border-border-control focus:ring-2 focus:ring-brand-dark focus:border-brand-dark outline-none transition-all bg-white" placeholder="Tell us about your energy storage needs..."></textarea>
              </div>
              <button type="submit" className="w-full py-4 bg-brand-green hover:bg-brand-green-hover text-brand-dark font-semibold rounded-xl shadow-sm transition-colors text-lg focus-visible:outline-2 focus-visible:outline-brand-dark">
                Send Message
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
