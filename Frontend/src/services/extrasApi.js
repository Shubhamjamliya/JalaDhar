import api from './api';

const data = (promise) => promise.then((response) => response.data);

// Expert rewards and benefits
export const getMyBenefits = () => data(api.get('/vendors/benefits'));
export const submitBenefitRequest = (body) => data(api.post('/vendors/benefits/requests', body));
export const getBenefitOffers = () => data(api.get('/admin/benefits/offers'));
export const saveBenefitOffer = (offer) =>
  data(offer._id ? api.put(`/admin/benefits/offers/${offer._id}`, offer) : api.post('/admin/benefits/offers', offer));
export const deleteBenefitOffer = (id) => data(api.delete(`/admin/benefits/offers/${id}`));
export const getBenefitRequests = () => data(api.get('/admin/benefits/requests'));
export const updateBenefitRequest = (id, body) => data(api.patch(`/admin/benefits/requests/${id}`, body));

// Landing page news, website reviews and visitor count
export const getSiteContent = () => data(api.get('/site'));
export const countSiteVisit = () => data(api.post('/site/visit'));
export const submitSiteReview = (review) => data(api.post('/site/reviews', review));
export const getAdminSiteContent = () => data(api.get('/admin/site'));
export const saveLandingPost = (post) =>
  data(post._id ? api.put(`/admin/site/posts/${post._id}`, post) : api.post('/admin/site/posts', post));
export const deleteLandingPost = (id) => data(api.delete(`/admin/site/posts/${id}`));
export const setSiteReviewApproval = (id, isApproved) => data(api.patch(`/admin/site/reviews/${id}`, { isApproved }));
export const deleteSiteReview = (id) => data(api.delete(`/admin/site/reviews/${id}`));
export const getNewsExperts = () => data(api.get('/admin/site/experts'));
export const uploadNewsImage = (file) => {
  const form = new FormData();
  form.append('image', file);
  return data(api.post('/admin/site/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } }));
};
