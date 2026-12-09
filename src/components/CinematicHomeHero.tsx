import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import coffeeEstateImage from '../assets/images/coffee_arecanut_estate_1794709367051.jpg';
import koppaTownImage from '../assets/images/koppa_town_landscape_1794709366123.jpg';
import malnadCultureImage from '../assets/images/malnad_cultural_heritage_1794709367996.jpg';
import malnadHillsImage from '../assets/images/malnad_hills_road_1794833446049.jpg';
import tungaRiverImage from '../assets/images/tunga_river_bridge_1794709366458.jpg';
import '../styles/cinematic-home-hero.css';

const MALNAD_SCENES = [
  { image: coffeeEstateImage, label: 'Coffee & arecanut estates' },
  { image: malnadHillsImage, label: 'The misty Malnad hills' },
  { image: koppaTownImage, label: 'Koppa town' },
  { image: malnadCultureImage, label: 'Malnad culture' },
  { image: tungaRiverImage, label: 'The Tunga river' },
];

export function CinematicHomeHero() {
  const heroRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduceMotion = useReducedMotion();
  const [activeScene, setActiveScene] = useState(0);
  const [scenePlaying, setScenePlaying] = useState(!reduceMotion);

  useEffect(() => {
    if (reduceMotion || !scenePlaying) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setActiveScene((index) => (index + 1) % MALNAD_SCENES.length);
      }
    }, 7200);
    return () => window.clearInterval(timer);
  }, [reduceMotion, scenePlaying]);

  useEffect(() => {
    const hero = heroRef.current;
    const canvas = canvasRef.current;
    if (!hero || !canvas || reduceMotion || window.innerWidth < 768) return;

    let disposed = false;
    let frame = 0;
    let renderer: import('three').WebGLRenderer | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let observer: IntersectionObserver | undefined;
    let scene: import('three').Scene | undefined;
    let camera: import('three').PerspectiveCamera | undefined;
    let points: import('three').Points<import('three').BufferGeometry, import('three').PointsMaterial> | undefined;

    const stop = () => {
      window.cancelAnimationFrame(frame);
      frame = 0;
    };
    const draw = () => {
      if (disposed || !renderer || !scene || !camera || !points) return;
      points.rotation.y += 0.00035;
      points.rotation.x = Math.sin(performance.now() * 0.00012) * 0.025;
      renderer.render(scene, camera);
      frame = window.requestAnimationFrame(draw);
    };

    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (!frame) frame = window.requestAnimationFrame(draw);
      } else {
        stop();
        frame = 0;
      }
    }, { threshold: 0.05 });
    observer.observe(hero);

    void import('three').then((THREE) => {
      if (disposed) return;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(hero.clientWidth, hero.clientHeight, false);
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(45, hero.clientWidth / hero.clientHeight, 0.1, 100);
        camera.position.z = 8;

        const count = 90;
        const positions = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          positions[i * 3] = (Math.random() - 0.5) * 13;
          positions[i * 3 + 1] = (Math.random() - 0.5) * 6.5;
          positions[i * 3 + 2] = (Math.random() - 0.5) * 3;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const material = new THREE.PointsMaterial({ color: '#dfb978', size: 0.025, transparent: true, opacity: 0.5, sizeAttenuation: true });
        points = new THREE.Points(geometry, material);
        scene.add(points);

        const resize = () => {
          if (!renderer || !camera) return;
          const { clientWidth, clientHeight } = hero;
          camera.aspect = clientWidth / Math.max(clientHeight, 1);
          camera.updateProjectionMatrix();
          renderer.setSize(clientWidth, clientHeight, false);
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(hero);
        if (hero.getBoundingClientRect().bottom > 0 && hero.getBoundingClientRect().top < window.innerHeight && !frame) {
          frame = window.requestAnimationFrame(draw);
        }
      } catch {
        // The photo and CSS atmosphere remain complete if WebGL is unavailable.
      }
    });

    return () => {
      disposed = true;
      stop();
      observer?.disconnect();
      resizeObserver?.disconnect();
      points?.geometry.dispose();
      points?.material.dispose();
      renderer?.dispose();
    };
  }, [reduceMotion]);

  const activeSceneData = MALNAD_SCENES[activeScene];

  return (
    <section ref={heroRef} className="cinematic-hero" aria-labelledby="cinematic-hero-title">
      <div className="cinematic-hero__visual" aria-hidden="true">
        <AnimatePresence initial={false} mode="sync">
          <motion.img
            key={activeSceneData.image}
            className="cinematic-hero__image"
            src={activeSceneData.image}
            alt=""
            fetchPriority={activeScene === 0 ? 'high' : 'auto'}
            initial={reduceMotion ? false : { opacity: 0, scale: 1.09, x: 12 }}
            animate={{ opacity: 1, scale: reduceMotion ? 1 : 1.035, x: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 1.01 }}
            transition={reduceMotion ? { duration: 0 } : { opacity: { duration: 1.4 }, scale: { duration: 8, ease: 'linear' }, x: { duration: 1.6 } }}
          />
        </AnimatePresence>
      </div>
      <div className="cinematic-hero__shade" aria-hidden="true" />
      <div className="cinematic-hero__light" aria-hidden="true" />
      <div className="cinematic-hero__grain" aria-hidden="true" />
      <canvas ref={canvasRef} className="cinematic-hero__particles" aria-hidden="true" />

      <div className="cinematic-hero__content">
        <motion.div
          className="cinematic-hero__copy"
          initial={reduceMotion ? false : { opacity: 0, y: 22 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="cinematic-hero__eyebrow"><i /> KOPPA · MALNAD · KARNATAKA</span>
          <h1 id="cinematic-hero-title">The stories<br /><em>beneath the hills.</em></h1>
          <p className="cinematic-hero__kannada" lang="kn">ಮಲೆನಾಡಿನ ನೆಲದ ನಾಡಿಮಿಡಿತ</p>
          <p className="cinematic-hero__description">Local voices. Stories that matter. The latest from the heart of Malnad.</p>
          <a className="cinematic-hero__cta" href="#latest-news-feed">
            Explore today’s stories <span aria-hidden="true">↘</span>
          </a>
        </motion.div>
        <div className="cinematic-hero__signature" aria-hidden="true">
          <span className="cinematic-hero__rule" />
          <span>ಮಲೆನಾಡಿನ ಸುದ್ದಿ · SINCE KOPPA</span>
        </div>
        <div className="cinematic-hero__scene-control" role="group" aria-label="Malnad photo scenes">
          <span className="cinematic-hero__scene-label" aria-live="polite">{activeSceneData.label}</span>
          <div className="cinematic-hero__scene-dots">
            {MALNAD_SCENES.map((item, index) => (
              <button
                key={item.label}
                type="button"
                className={index === activeScene ? 'is-active' : ''}
                aria-label={`Show ${item.label}`}
                aria-pressed={index === activeScene}
                onClick={() => setActiveScene(index)}
              />
            ))}
          </div>
          <button
            type="button"
            className="cinematic-hero__play"
            aria-label={scenePlaying ? 'Pause scene animation' : 'Play scene animation'}
            aria-pressed={!scenePlaying}
            onClick={() => setScenePlaying((playing) => !playing)}
          >
            {scenePlaying ? 'PAUSE' : 'PLAY'}
          </button>
        </div>
      </div>
    </section>
  );
}
