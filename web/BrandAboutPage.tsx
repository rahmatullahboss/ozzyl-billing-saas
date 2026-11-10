import {BrandPolicyLayout,BrandPageCard,BrandPageGrid,BrandPageSection} from './BrandPolicyLayout';

export function BrandAboutPage() {
  return <BrandPolicyLayout
    eyebrow="পরিচিতি · Ozzyl Billing"
    title="দোকানের বিলিং, আরও সহজে"
    summary="Ozzyl Billing হলো দোকানের দৈনন্দিন বিল, রসিদ, পণ্য তালিকা ও বিক্রির হিসাব পরিচালনার জন্য তৈরি একটি ওয়েবভিত্তিক সফটওয়্যার।">
    <BrandPageSection id="about-purpose" title="আমরা কী সহজ করতে চাই">
      <p>ছোট ও মাঝারি দোকানের মালিক যেন দ্রুত বিল তৈরি করতে, গ্রাহকের লেনদেনের রেকর্ড রাখতে এবং নিজস্ব বিক্রির হিসাব বুঝতে পারেন—এই কাজগুলো সহজ করাই আমাদের পণ্যের লক্ষ্য।</p>
      <p>পণ্য বা সেবার নাম লিখে বিল করা যায়। চাইলে পুনর্ব্যবহারযোগ্য পণ্য তালিকা, ঐচ্ছিক পিস-স্টক, বারকোড ও বিভিন্ন মাপের রসিদ ব্যবহার করা যায়।</p>
    </BrandPageSection>
    <BrandPageSection id="about-features" title="পণ্যে যে সুবিধাগুলো রয়েছে">
      <BrandPageGrid>
        <BrandPageCard title="বিল ও রসিদ"><p>বিল নম্বর, বিক্রির রেকর্ড এবং প্রিন্ট বা পুনঃপ্রিন্ট করার ব্যবস্থা।</p></BrandPageCard>
        <BrandPageCard title="মালিক ও ক্যাশিয়ার"><p>মালিকের পূর্ণ রিপোর্ট ও কর্মীর নির্ধারিত কাজের জন্য পৃথক অনুমতি।</p></BrandPageCard>
        <BrandPageCard title="পণ্য ও স্টক"><p>পণ্য তালিকা এবং প্রয়োজন অনুযায়ী পিস-স্টক ও বারকোড-সহ বিলিং।</p></BrandPageCard>
        <BrandPageCard title="বিক্রির প্রতিবেদন"><p>তারিখভিত্তিক বিক্রির সারাংশ, পেমেন্টের ধরন ও মালিকের CSV এক্সপোর্ট।</p></BrandPageCard>
      </BrandPageGrid>
    </BrandPageSection>
    <BrandPageSection id="about-clarity" title="ব্যবহারের আগে যা জানা দরকার">
      <p>Ozzyl Billing সাধারণ বাণিজ্যিক বিলিং সফটওয়্যার। এর সাধারণ বিক্রয় রসিদকে স্বয়ংক্রিয়ভাবে সরকার-অনুমোদিত VAT/EFD চালান হিসেবে ধরে নেওয়া যাবে না। ব্যবসাভেদে প্রযোজ্য কর ও রেকর্ড সংরক্ষণের নিয়ম সংশ্লিষ্ট ব্যবসার কর্তৃপক্ষকে যাচাই করতে হবে।</p>
      <p>পণ্যের বৈশিষ্ট্য এবং উপলব্ধতা সময়ের সঙ্গে বদলাতে পারে। ডিলারশিপ নিতে আগ্রহীদের জন্য <a href="/dealers">ডিলারশিপের পরিচিতি</a> আলাদা রয়েছে।</p>
    </BrandPageSection>
    <BrandPageSection id="about-company" title="প্রাতিষ্ঠানিক পরিচয়">
      <p>এই পৃষ্ঠায় যাচাই না-করা নিবন্ধন নম্বর, অনুমোদন, ঠিকানা, আন্তর্জাতিক সনদ বা গ্রাহকের প্রশংসাপত্র প্রকাশ করা হচ্ছে না। প্রতিষ্ঠানের আইনগত পরিচয়ের বিবরণ প্রমাণ যাচাই ও প্রকাশের অনুমতি পাওয়ার পর যোগ করা হবে।</p>
    </BrandPageSection>
  </BrandPolicyLayout>;
}
