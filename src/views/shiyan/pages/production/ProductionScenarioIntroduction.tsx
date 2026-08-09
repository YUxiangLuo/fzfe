import React, { useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Swiper, SwiperSlide } from 'swiper/react';
import { Navigation, Pagination, Autoplay, A11y } from 'swiper/modules';
import type { Swiper as SwiperType } from 'swiper';
import 'swiper/css';
import 'swiper/css/navigation';
import 'swiper/css/pagination';

// 自定义分页器样式
const paginationStyle = `
  .swiper-pagination-custom .swiper-pagination-bullet {
    width: 8px;
    height: 8px;
    background: rgba(255, 255, 255, 0.7);
    opacity: 1;
    transition: all 0.3s;
  }
  .swiper-pagination-custom .swiper-pagination-bullet:hover {
    background: rgba(255, 255, 255, 1);
  }
  .swiper-pagination-custom .swiper-pagination-bullet-active {
    width: 24px;
    background: rgb(37, 99, 235);
    border-radius: 4px;
  }
`;

const ProductionScenarioIntroduction: React.FC = () => {
  const navigate = useNavigate();
  const [hasViewedAll, setHasViewedAll] = useState(false);
  // Accumulator only: the updater reads `prev` to decide when every slide
  // has been seen, but the set itself is never rendered.
  const [, setViewedSlides] = useState<Set<number>>(new Set([0])); // 初始包含第一张


  const images = [
    { webp: '/images/plan1-v2.webp', png: '/images/plan1.png', width: 1440, height: 1178 },
    { webp: '/images/plan2-v2.webp', png: '/images/plan2.png', width: 1440, height: 1181 },
  ];

  const handleSlideChange = (swiper: SwiperType) => {
    const currentIndex = swiper.realIndex;

    // 记录已访问的图片索引
    setViewedSlides((prev) => {
      const newSet = new Set(prev);
      newSet.add(currentIndex);

      // 如果已经访问过所有图片，标记为已全部查看
      if (newSet.size >= images.length) {
        setHasViewedAll(true);
      }

      return newSet;
    });
  };

  const handlePrevious = () => {
    navigate('/evaluation');
  };

  const handleNext = () => {
    if (hasViewedAll) {
      navigate('/production/role-intro');
    }
  };

  return (
    <div className="h-full flex flex-col gap-4">
      {/* 自定义样式 */}
      <style>{paginationStyle}</style>

      {/* 情境图片轮播展示 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 flex-1 flex items-center justify-center min-h-0 overflow-hidden">
        {/* 图片容器：宽度100%，高度为宽度的9/16，但不超过父容器高度 */}
        <div className="relative w-full max-h-full" style={{ aspectRatio: '16/9' }}>
          <Swiper
            modules={[Navigation, Pagination, Autoplay, A11y]}
            navigation={{
              prevEl: '.swiper-button-prev-custom',
              nextEl: '.swiper-button-next-custom',
            }}
            pagination={{
              el: '.swiper-pagination-custom',
              clickable: true,
            }}
            a11y={{
              prevSlideMessage: '上一张生产计划情景图片',
              nextSlideMessage: '下一张生产计划情景图片',
              paginationBulletMessage: '转到第 {{index}} 张生产计划情景图片',
            }}
            loop={true}
            autoplay={{
              delay: 4000,
              disableOnInteraction: false,
            }}
            speed={800}
            onSlideChange={handleSlideChange}
            className="w-full h-full rounded-lg overflow-hidden"
          >
            {images.map((image, index) => (
              <SwiperSlide key={image.webp}>
                <div className="w-full h-full flex items-center justify-center bg-gray-100">
                  <picture className="contents">
                    <source srcSet={image.webp} type="image/webp" />
                    <img
                      src={image.png}
                      alt={`生产计划情景 ${index + 1}`}
                      width={image.width}
                      height={image.height}
                      loading={index === 0 ? 'eager' : 'lazy'}
                      fetchPriority={index === 0 ? 'high' : 'low'}
                      decoding="async"
                      className="max-w-full max-h-full object-contain"
                    />
                  </picture>
                </div>
              </SwiperSlide>
            ))}

            {/* 自定义导航按钮 */}
            <button
              type="button"
              aria-label="上一张生产计划情景图片"
              className="swiper-button-prev-custom absolute left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-white/90 hover:bg-white rounded-full shadow-lg flex items-center justify-center cursor-pointer transition-all hover:scale-110"
            >
              <ChevronLeft aria-hidden="true" className="w-6 h-6 text-gray-700" />
            </button>
            <button
              type="button"
              aria-label="下一张生产计划情景图片"
              className="swiper-button-next-custom absolute right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 bg-white/90 hover:bg-white rounded-full shadow-lg flex items-center justify-center cursor-pointer transition-all hover:scale-110"
            >
              <ChevronRight aria-hidden="true" className="w-6 h-6 text-gray-700" />
            </button>

            {/* 自定义分页器 */}
            <div className="swiper-pagination-custom absolute bottom-4 left-0 right-0 flex justify-center gap-2 z-10"></div>
          </Swiper>
        </div>
      </div>

      {/* 底部导航按钮 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex-shrink-0">
        <div className="flex justify-between items-center">
          <button
            onClick={handlePrevious}
            className="flex items-center gap-2 px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium"
          >
            <ChevronLeft className="w-5 h-5" />
            上一步
          </button>

          <div className="flex items-center gap-4">
            <button
              onClick={handleNext}
              disabled={!hasViewedAll}
              className={`flex items-center gap-2 px-6 py-3 rounded-lg transition-colors font-medium ${
                hasViewedAll
                  ? 'bg-blue-600 hover:bg-blue-700 text-white cursor-pointer'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
              title={!hasViewedAll ? '请先查看所有图片' : ''}
            >
              下一步
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductionScenarioIntroduction;
