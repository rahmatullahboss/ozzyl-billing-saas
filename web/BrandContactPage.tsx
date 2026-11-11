import {BrandPolicyLayout,BrandPageSection,BrandPageGrid,BrandPageCard} from './BrandPolicyLayout';

export function BrandContactPage() {
  return <BrandPolicyLayout
    eyebrow="যোগাযোগ · যাচাই-সাপেক্ষ তথ্য"
    title="Ozzyl Billing-এর সঙ্গে যোগাযোগ"
    summary="পণ্য, অ্যাকাউন্ট, বিলিং বা ডিলারশিপ সম্পর্কিত প্রশ্নের জন্য উপযুক্ত যোগাযোগের পথ প্রকাশ করাই এই পৃষ্ঠার উদ্দেশ্য।"
    draft>
    <BrandPageSection id="contact-verification" title="অফিসিয়াল যোগাযোগের তথ্য যাচাই চলছে">
      <div className="obp-callout">
        <p><strong>প্রকাশ-পূর্ব শর্ত:</strong> অনুমোদিত সাপোর্ট ইমেইল, ফোন নম্বর, দাপ্তরিক ঠিকানা ও যোগাযোগের সময় এখনো যাচাই করা হয়নি। ফলে এখানে কোনো অনুমাননির্ভর ঠিকানা, নম্বর বা কার্যকর ফর্ম দেখানো হচ্ছে না।</p>
        <p>যাচাইকৃত চ্যানেল প্রকাশের আগে এই পৃষ্ঠাকে সম্পূর্ণ যোগাযোগ-সুবিধা হিসেবে প্রচার করা উচিত নয়।</p>
      </div>
    </BrandPageSection>
    <BrandPageSection id="contact-topics" title="যেসব বিষয়ে সহায়তা প্রয়োজন হতে পারে">
      <BrandPageGrid>
        <BrandPageCard title="অ্যাকাউন্ট"><p>ইমেইল যাচাই, সাইন-ইন, কর্মী আমন্ত্রণ বা অ্যাকাউন্ট অ্যাক্সেস।</p></BrandPageCard>
        <BrandPageCard title="বিলিং ও ব্যবহার"><p>বিল তৈরি, রসিদ, পণ্য তালিকা, স্টক বা রিপোর্ট।</p></BrandPageCard>
        <BrandPageCard title="সাবস্ক্রিপশন"><p>ট্রায়াল, সেবা নবায়ন ও অর্থ গ্রহণের যাচাইকৃত প্রক্রিয়া।</p></BrandPageCard>
        <BrandPageCard title="ডিলারশিপ"><p>যোগ্যতা, এলাকা, আবেদন প্রক্রিয়া ও ব্যক্তিগত চুক্তি সম্পর্কে অনুসন্ধান।</p></BrandPageCard>
      </BrandPageGrid>
    </BrandPageSection>
    <BrandPageSection id="contact-safety" title="আপনার তথ্য সুরক্ষিত রাখুন">
      <p>কোনো অযাচাইকৃত সামাজিক মাধ্যম, ব্যক্তিগত নম্বর বা তৃতীয় পক্ষের কাছে পাসওয়ার্ড, OTP, গ্রাহকের তথ্য, পেমেন্টের প্রমাণ বা পরিচয়পত্র পাঠাবেন না। কেবল যাচাইকৃত অফিসিয়াল চ্যানেল প্রকাশিত হওয়ার পর তা ব্যবহার করুন।</p>
      <p>বিদ্যমান অ্যাকাউন্টে প্রবেশ করতে <a href="/login">লগইন পেজে</a> যেতে পারেন; লগইন পেজ যোগাযোগ-অনুরোধ জমা নেওয়ার মাধ্যম নয়।</p>
    </BrandPageSection>
  </BrandPolicyLayout>;
}
